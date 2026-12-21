// PROTOTYPE (statewalker/statewalker-root#974): the test fragment's archives as the runners upload
// them: v1, v2, and variant `i` (the same code with another id and another constant, so another
// content hash and another code id: the "many codes" case).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dist = join(import.meta.dirname, "dist");
export const ID = "org.example.counter";

export const archive = (dir) => {
  const manifest = JSON.parse(readFileSync(join(dist, dir, "fragment.json"), "utf8"));
  return { manifest, code: readFileSync(join(dist, dir, manifest.runtime.file), "utf8") };
};
export const v1 = archive("counter");

/** Archive `i`: fragment id `org.example.counter<i>`, VARIANT `v<i>`. */
export function variant(i) {
  const id = `${ID}${i}`;
  const code = v1.code
    .replace(`const ID = "${ID}"`, `const ID = "${id}"`)
    .replace('const VARIANT = "v0"', `const VARIANT = "v${i}"`);
  if (code === v1.code) throw new Error("the variant's constants were not found in the archive");
  const hash = createHash("sha256").update(code).digest("hex").slice(0, 16);
  const { manifest } = v1;
  return {
    manifest: {
      ...manifest,
      id,
      runtime: { ...manifest.runtime, hash, file: `runtime.${hash}.js` },
    },
    code,
  };
}
