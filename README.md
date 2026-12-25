# Python for Matrix

A [Matrix](https://github.com/vaclovas2020/matrix) plugin for Python. It runs two of
[Astral](https://astral.sh)'s language servers where the workspace is, on the SSH host when one
is connected, else on this Mac:

- **[ty](https://docs.astral.sh/ty/)**: type and syntax errors, completion, hover, signature
  help, go to definition, also into files that aren't open, and the outline (⇧⌘O)
- **[Ruff](https://docs.astral.sh/ruff/)**: lint warnings, and Format Document

It serves the files Matrix knows as Python, such as `.py` and `.pyw`, and stubs (`.pyi`) in Matrix
1.12.0 or later. It needs Matrix 1.10.0 or later.

## Install

From the marketplace, on Matrix's Plugins page, once it is listed there. Or build it and pick
the `dist` folder, or the zip, in **Plugins › Install from File…**.

### ty and Ruff

The plugin runs those in the project's `.venv` or `venv`, so a project can pick their versions,
else those in the login shell's `PATH` or in `~/.local/bin`. When one is missing, Matrix offers
to install it: with `uv tool install` where there is [uv](https://docs.astral.sh/uv/), else with
Astral's installer, into `~/.local/bin`. Neither needs `sudo`, nor Python itself.

Matrix up to 1.12.0 only asks about one of them when both are missing. Click the other's "not
installed" entry in the status bar to install it too.

Each works without the other. Without ty, syntax errors don't show, as Ruff leaves them to it.

## Set up a project

**Packages**: ty finds the packages your code imports in the active virtual environment, else in
the project's `.venv` or `venv`, else those of the `python3` in `PATH`. For an environment
elsewhere, name it in `pyproject.toml`:

```toml
[tool.ty.environment]
python = "../envs/app"
```

While it runs, ty sees the files you open and edit in Matrix, but not what changes outside it.
After installing packages, making an environment or switching branches in a terminal, close the
folder and open it again if ty still shows errors from before.

**Rules and style**: both read the project's `pyproject.toml`, or a `ty.toml` and `ruff.toml`:

```toml
[tool.ty.rules]
possibly-unresolved-reference = "warn"

[tool.ruff]
line-length = 100

[tool.ruff.lint]
extend-select = ["B", "UP"]
```

See the settings of [ty](https://docs.astral.sh/ty/reference/configuration/) and
[Ruff](https://docs.astral.sh/ruff/settings/).

## Develop

```sh
npm install
npm test           # vitest; the tests with the real ty and Ruff are skipped without them
npm run typecheck
npm run lint
npm run build      # dist/: plugin.json and index.js
npm run zip        # python-<version>.zip
```

`src/servers.ts` says how the servers are found, started and installed. Matrix does the rest,
through `api.languages.registerServer`.

## Release

Raise `version` in `plugin.json` and `package.json`, then push a tag `v<version>`. The
release workflow tests, builds and publishes a GitHub release with `python-<version>.zip`
attached, which the marketplace picks up.
