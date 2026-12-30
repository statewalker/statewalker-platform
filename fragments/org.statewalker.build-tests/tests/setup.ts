// The tests' setup: Vitest for a loaded Worker (src/generated/vitest.js), which the fragment's build
// makes, made when it is not there yet.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function setup() {
  const root = join(import.meta.dirname, "..");
  if (!existsSync(join(root, "src/generated/vitest.js")))
    execFileSync(process.execPath, [join(root, "scripts/build-runner.mjs")], { stdio: "inherit" });
}
