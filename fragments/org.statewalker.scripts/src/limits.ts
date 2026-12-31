// The values of the contract (api.ts) that the Worker of an exported application needs, apart from
// it: that Worker is bundled without the contract (standalone/worker.ts). Their types are the
// contract's, so one that differs does not compile.

import type * as api from "./api.js";

export const MAX_BLOB: typeof api.MAX_BLOB = 10_000_000;
export const MAX_BODY: typeof api.MAX_BODY = 10_000_000;
export const MAX_COUNTED: typeof api.MAX_COUNTED = 100_000;
export const MAX_LISTED: typeof api.MAX_LISTED = 1000;
export const MAX_ROWS: typeof api.MAX_ROWS = 500;
export const SOURCE_KINDS: typeof api.SOURCE_KINDS = ["service", "database", "folder"];
export const SOURCE_NAME: typeof api.SOURCE_NAME = "^[a-z][A-Za-z0-9_]*$";
