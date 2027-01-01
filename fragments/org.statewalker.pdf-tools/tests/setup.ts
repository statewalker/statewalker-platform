// The tests' setup: the source of the Worker that works on PDFs (src/generated/worker.js), which the
// fragment's build generates, generated when it is not there yet.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function setup() {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "src/generated/worker.js")))
    execFileSync(process.execPath, [join(root, "scripts/build-worker.mjs")], {
      stdio: "inherit",
    });
}
