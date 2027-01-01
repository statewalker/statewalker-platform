// The worker of a site's pages: DuckDB over the files they read. One bundle, `engine.js` of the site
// (scripts/site.ts), started by ./sql.ts at the first query.

import { servePage } from "../engine/page-worker.js";

servePage(self as never);
