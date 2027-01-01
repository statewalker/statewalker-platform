// The tests' setup: the source of the Worker and the codecs (src/generated/), which the
// fragment's build generates, generated when they are not there yet.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function setup() {
  const root = join(import.meta.dirname, "..");
  if (["worker", "codec"].some((f) => !existsSync(join(root, `src/generated/${f}.js`))))
    execFileSync(process.execPath, [join(root, "scripts/build-worker.mjs")], {
      stdio: "inherit",
    });
}
