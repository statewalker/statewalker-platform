// The page's engine for other fragments' client halves: a question's files, open as tables in a
// worker of the page. A client half that uses it gives it the page once (`setPage`, in its `start`).

export type { Param, Params } from "../src/engine/database.js";
export { PAGE_BYTES } from "../src/engine/kinds.js";
export { EngineProblem, type Opened, type PageEngine } from "./engine.js";
export { OpenFiles, type Reading } from "./files.js";
export { readFile, run, setPage } from "./page.js";
