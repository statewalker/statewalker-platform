// The tests' setup: DuckDB, and what a site has of it, which the package's build makes too
// (scripts/engine.ts, scripts/site.ts), made when they are not there yet.

import { makeSite } from "../scripts/site.ts";

export default () => makeSite();
