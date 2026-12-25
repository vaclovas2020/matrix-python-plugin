import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activate } from ".";
import type { MatrixPluginAPI } from "./matrix";
import { RUFF, RUFF_INSTALL, RUFF_LAUNCHER, TY, TY_INSTALL, TY_LAUNCHER } from "./servers";
import { Server } from "./test/lsp";

/** The workspace's folder. */
let dir: string;
/** The only folder on the PATH of `run`. */
let bin: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "matrix-python-")));
  bin = join(dir, "bin");
  mkdirSync(bin);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Writes a file of the workspace. */
function write(file: string, text: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

/** Puts a command in a folder of the workspace, by default the one on PATH. */
function stub(name: string, body = `echo ${name} "$@"`, folder = "bin") {
  write(`${folder}/${name}`, `#!/bin/sh\n${body}\n`);
  chmodSync(join(dir, folder, name), 0o755);
}

/** Runs a script as Matrix does, in the workspace's folder. */
function run(script: string, env: Record<string, string> = {}, input = "") {
  const r = spawnSync("/bin/sh", ["-c", script], { cwd: dir, env: { PATH: bin, ...env }, input, encoding: "utf8" });
  return { code: r.status, out: r.stdout.trim() };
}

describe("the plugin", () => {
  it("adds stubs to Python, and registers ty and Ruff", () => {
    const register = vi.fn<NonNullable<MatrixPluginAPI["languages"]["register"]>>(() => () => {});
    const registerServer = vi.fn<MatrixPluginAPI["languages"]["registerServer"]>(() => () => {});
    activate({ languages: { register, registerServer } });
    expect(register).toHaveBeenCalledExactlyOnceWith({ id: "python", extensions: [".pyi"] });
    expect(registerServer.mock.calls).toEqual([[TY], [RUFF]]);
  });

  it("works in a Matrix that can't add file types", () => {
    const registerServer = vi.fn<MatrixPluginAPI["languages"]["registerServer"]>(() => () => {});
    activate({ languages: { registerServer } });
    expect(registerServer).toHaveBeenCalledTimes(2);
  });

  it("has the same version in plugin.json and package.json", () => {
    const version = (f: string) => (JSON.parse(readFileSync(f, "utf8")) as { version: string }).version;
    expect(version("plugin.json")).toBe(version("package.json"));
  });
});

describe.each([
  ["ty", TY_LAUNCHER],
  ["ruff", RUFF_LAUNCHER],
])("the launcher of %s", (tool, script) => {
  it("prefers the project's own, in .venv and then in venv", () => {
    stub(tool, 'echo path "$@"');
    expect(run(script)).toEqual({ code: 0, out: "path server" });
    stub(tool, 'echo venv "$@"', "venv/bin");
    expect(run(script)).toEqual({ code: 0, out: "venv server" });
    stub(tool, 'echo .venv "$@"', ".venv/bin");
    expect(run(script)).toEqual({ code: 0, out: ".venv server" });
  });

  it("passes over one that can't run its server", () => {
    stub(tool, "exit 2", ".venv/bin");
    stub(tool);
    expect(run(script)).toEqual({ code: 0, out: `${tool} server` });
  });

  it("leaves Matrix's first message to the server", () => {
    stub(tool, "read -r line; echo \"$line\"");
    expect(run(script, {}, "initialize\n").out).toBe("initialize");
  });

  it("exits as a missing command does without any", () => {
    expect(run(script)).toEqual({ code: 127, out: "" });
  });
});

describe("the environment ty is given", () => {
  const venv = (env?: Record<string, string>) => run(TY_LAUNCHER, env).out;
  beforeEach(() => stub("ty", 'echo "$VIRTUAL_ENV"'));

  it("is venv, which ty doesn't look for", () => {
    write("venv/pyvenv.cfg", "");
    expect(venv()).toBe(join(dir, "venv"));
  });

  it("is left to ty when one is active, there is a .venv, or venv is something else", () => {
    mkdirSync(join(dir, "venv"));
    expect(venv()).toBe("");
    write("venv/pyvenv.cfg", "");
    expect(venv({ VIRTUAL_ENV: "/active" })).toBe("/active");
    mkdirSync(join(dir, ".venv"));
    expect(venv()).toBe("");
  });
});

describe.each([
  ["ty", TY_INSTALL],
  ["ruff", RUFF_INSTALL],
])("the install command of %s", (tool, script) => {
  beforeEach(() => stub("sh", 'if [ $# = 0 ]; then read -r l; echo "ran $l"; else exec /bin/sh "$@"; fi'));

  it("is one line that any shell takes as one quoted word", () => {
    expect(script).toMatch(/^sh -c '[^'\\!\n]*'$/);
  });

  it("fits in a line typed into a terminal, which macOS cuts at 1024 bytes", () => {
    // Matrix types "; exit" after it.
    expect(Buffer.byteLength(script)).toBeLessThan(1000);
  });

  it("uses uv where there is one", () => {
    stub("uv");
    stub("curl");
    expect(run(script)).toEqual({ code: 0, out: `uv tool install ${tool}@latest` });
  });

  it.each([
    ["curl", "-LsSf"],
    ["wget", "-qO-"],
  ])("else runs Astral's installer, got with %s", (command, flags) => {
    stub(command);
    expect(run(script)).toEqual({ code: 0, out: `ran ${command} ${flags} https://astral.sh/${tool}/install.sh` });
  });

  it("says where to look without any of them", () => {
    expect(run(script).code).toBe(1);
  });
});

// ---------- with the real servers ----------

const GREETER = 'class Greeter:\n    """Says hello."""\n\n    def greet(self, name: str) -> str:\n        return "Hi " + name\n';
const MAIN = 'from greeter import Greeter\nfrom shouter import shout\n\ng = Greeter()\ns = g.greet("Ada")\nn: int = shout(s)\n';

type Link = { uri?: string; targetUri?: string };
type Item = { label: string };

const has = (tool: string) => spawnSync(tool, ["server", "--help"]).status === 0;

/** Runs a server in the workspace while `use` talks to it, and checks that it then ends well. */
async function serve(spec: typeof TY | typeof RUFF, use: (server: Server, caps: string[]) => Promise<void>) {
  const server = new Server(spec.command, spec.args, dir);
  try {
    const caps = await server.initialize("initializationOptions" in spec ? spec.initializationOptions : null);
    await use(server, Object.keys(caps).filter((c) => caps[c]));
    expect(await server.stop()).toBe(0);
  } finally {
    server.kill();
  }
}

describe.skipIf(!has("ty"))("ty", () => {
  it.each([".venv", "venv"])("serves a project with packages in %s", { timeout: 60_000 }, async (venv) => {
    execFileSync("python3", ["-m", "venv", "--without-pip", venv], { cwd: dir });
    const site = execFileSync(join(dir, venv, "bin/python"), ["-c", "import sysconfig; print(sysconfig.get_path('purelib'))"], { encoding: "utf8" }).trim();
    writeFileSync(join(site, "shouter.py"), "def shout(text: str) -> str:\n    return text.upper()\n");
    write("greeter.py", GREETER);
    write("main.py", MAIN);
    await serve(TY, async (server, caps) => {
      expect(caps).toEqual(expect.arrayContaining(["completionProvider", "hoverProvider", "signatureHelpProvider", "definitionProvider", "documentSymbolProvider"]));
      // One error only, so both imports were found.
      const errors = await server.open("main.py", MAIN);
      expect(errors).toEqual([expect.objectContaining({ severity: 1, code: "invalid-assignment" })]);

      const textDocument = { uri: server.uri("main.py") };
      const definition = async (line: number, character: number) =>
        (await server.request<Link[]>("textDocument/definition", { textDocument, position: { line, character } })).map((l) => l.targetUri ?? l.uri);
      // Into files that aren't open.
      expect(await definition(4, 7)).toEqual([server.uri("greeter.py")]);
      expect(await definition(5, 11)).toEqual([expect.stringMatching(/site-packages\/shouter\.py$/)]);

      const hover = await server.request<{ contents: { value: string } }>("textDocument/hover", { textDocument, position: { line: 3, character: 6 } });
      expect(hover.contents.value).toContain("Says hello.");
      const completion = await server.request<{ items: Item[] } | Item[]>("textDocument/completion", { textDocument, position: { line: 4, character: 6 } });
      expect((Array.isArray(completion) ? completion : completion.items).map((i) => i.label)).toContain("greet");
      const help = await server.request<{ signatures: Item[] }>("textDocument/signatureHelp", { textDocument, position: { line: 4, character: 12 } });
      expect(help.signatures[0].label).toContain("name: str");
    });
  });

  it("shows syntax errors, and reads stubs", { timeout: 60_000 }, async () => {
    await serve(TY, async (server) => {
      expect(await server.open("bad.py", "x = (\n")).toContainEqual(expect.objectContaining({ code: "invalid-syntax" }));
      expect(await server.open("good.pyi", "def f(x: int) -> str: ...\n")).toEqual([]);
    });
  });
});

describe.skipIf(!has("ruff"))("Ruff", () => {
  it("lints and formats, and leaves syntax errors to ty", { timeout: 60_000 }, async () => {
    await serve(RUFF, async (server, caps) => {
      expect(caps).toContain("documentFormattingProvider");
      // Among others: which rules are on by default changes between releases.
      expect(await server.open("main.py", "import os\nx = {'a':1}\n")).toContainEqual(expect.objectContaining({ code: "F401", severity: 2 }));
      const edits = await server.request<{ newText: string }[]>("textDocument/formatting", {
        textDocument: { uri: server.uri("main.py") },
        options: { tabSize: 4, insertSpaces: true },
      });
      expect(edits.map((e) => e.newText).join("")).toContain('x = {"a": 1}');
      expect(await server.open("bad.py", "x = (\n")).toEqual([]);
    });
  });

  it("goes by the project's configuration", { timeout: 60_000 }, async () => {
    write("pyproject.toml", '[tool.ruff.lint]\nignore = ["F401"]\n');
    await serve(RUFF, async (server) => {
      expect(await server.open("main.py", "import os\n")).toEqual([]);
    });
  });
});
