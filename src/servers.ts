// How Matrix finds, starts and installs ty and Ruff. Both are Astral's: single programs that
// need neither Python nor Node, with the language server built in (`ty server`).
import type { ServerSpec } from "./matrix";

/**
 * Starts a tool's server, in the workspace's folder: the one in the project's own virtual
 * environment, whose version the project picked, else the one on PATH. One that can't run
 * its server is passed over: a Ruff from before it had one, or an environment made on
 * another system. The check gets no input, as what comes in is already Matrix's first
 * message to the server. Nothing found exits as a missing command does (127), so Matrix
 * offers the install.
 */
const launcher = (tool: string, setup: string[] = []) =>
  [
    ...setup,
    `for c in .venv/bin/${tool} venv/bin/${tool} ${tool}; do`,
    '  if command -v "$c" >/dev/null 2>&1 && "$c" server --help </dev/null >/dev/null 2>&1; then exec "$c" server; fi',
    "done",
    "exit 127",
  ].join("\n");

/**
 * ty finds the packages of an active environment or of `.venv` by itself, but not of `venv`,
 * the other usual name. A project's own configuration still goes before VIRTUAL_ENV.
 */
export const TY_LAUNCHER = launcher("ty", [
  'if [ -z "$VIRTUAL_ENV" ] && [ ! -e .venv ] && [ -f venv/pyvenv.cfg ]; then export VIRTUAL_ENV="$PWD/venv"; fi',
]);

export const RUFF_LAUNCHER = launcher("ruff");

/**
 * Installs a tool with uv where there is one, so that `uv tool upgrade` knows it, else with
 * Astral's installer. Neither needs sudo. Matrix types it into a terminal, whose shell may
 * be any, so it is one line for sh, in single quotes, and so has none inside, nor a
 * backslash or an exclamation mark.
 */
const install = (tool: string) =>
  `sh -c '${[
    "has() { command -v $1 >/dev/null 2>&1; }",
    `u=https://astral.sh/${tool}/install.sh`,
    `if has uv; then uv tool install ${tool}@latest`,
    "elif has curl; then curl -LsSf $u | sh",
    "elif has wget; then wget -qO- $u | sh",
    `else echo "Neither uv, curl nor wget is here. See https://docs.astral.sh/${tool}/installation" >&2; exit 1; fi`,
  ].join("; ")}'`;

export const TY_INSTALL = install("ty");
export const RUFF_INSTALL = install("ruff");

/** Where uv and the installer put the tools, which a login shell's PATH may lack. */
const PATHS = ["$HOME/.local/bin"];

export const TY = {
  id: "ty",
  name: "ty",
  languages: ["python"],
  command: "sh",
  args: ["-c", TY_LAUNCHER],
  paths: PATHS,
  install: { command: TY_INSTALL, label: "Install ty" },
} satisfies ServerSpec;

export const RUFF = {
  id: "ruff",
  name: "Ruff",
  languages: ["python"],
  command: "sh",
  args: ["-c", RUFF_LAUNCHER],
  paths: PATHS,
  // ty shows syntax errors too, and both would show each one twice. The log goes to stderr,
  // whose end Matrix shows when a server fails, so only errors are logged.
  initializationOptions: { settings: { showSyntaxErrors: false, logLevel: "error" } },
  install: { command: RUFF_INSTALL, label: "Install Ruff" },
} satisfies ServerSpec;
