// The Python plugin for Matrix: runs ty and Ruff where the workspace is. ty checks types and
// answers completion, hover, go to definition, signature help and the outline; Ruff lints
// and formats, which ty doesn't.
import type { MatrixPluginAPI } from "./matrix";
import { RUFF, TY } from "./servers";

export function activate(api: MatrixPluginAPI) {
  // Monaco doesn't count stubs as Python. A Matrix that can't be told opens them as plain text.
  api.languages.register?.({ id: "python", extensions: [".pyi"] });
  api.languages.registerServer(TY);
  api.languages.registerServer(RUFF);
}
