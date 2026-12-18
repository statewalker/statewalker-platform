// The tests' setup: the Astro builder Worker's source (src/generated/loaded-builder.js), which the
// fragment's build generates, generated when it is not there yet.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function setup() {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "src/generated/loaded-builder.js")))
    execFileSync(process.execPath, [join(root, "scripts/build-loaded-builder.mjs")], {
      stdio: "inherit",
    });
}
