// The tests' setup: DuckDB, which the package's build makes too (scripts/engine.ts), made when it is
// not there yet.

import { makeEngine } from "../scripts/engine.ts";

export default () => makeEngine();
