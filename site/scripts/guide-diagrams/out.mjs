// Where the guide's diagrams go: docs/diagrams/guide/ (not a diagram script: index.mjs skips it).

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const OUT = join(dirname(fileURLToPath(import.meta.url)), "../../../docs/diagrams/guide");
