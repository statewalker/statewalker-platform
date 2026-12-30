// The tests' setup: the platform's modules and texts (src/generated/platform.js), which the
// fragment's build generates, generated when they are not there yet.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function setup() {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "src/generated/platform.js")))
    execFileSync(process.execPath, [join(root, "scripts/build-platform.mjs")], {
      stdio: "inherit",
    });
}
