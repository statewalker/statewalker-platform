// The catalog the files app's app runtimes are created against (statewalker/statewalker-root#736):
// the application `org.statewalker.app-files`, with the S3 fragment (a server half) and the files
// fragment it requires. The manifests are those of their `fragment.jsonc`
// (tests/app-runtime.cellb-node.test.ts checks it).
import { COMMANDS as S3_COMMANDS } from "../fragments/s3/module/index.js";

export const APPLICATION = "org.statewalker.app-files";
export const FILES = "org.statewalker.fragment-files";
export const S3 = "org.statewalker.fragment-s3";

const snapshot = (commands) => ({
  commands: commands.map((id) => ({ id })),
  adapters: [],
  extensions: [],
});

/** @type {import("@statewalker/kernel-legacy.core").RuntimeCatalog} */
export const catalog = {
  features: [
    {
      $schema: "https://statewalker.dev/schemas/feature/1.json",
      id: APPLICATION,
      version: "0.1.0",
      brand: { name: "Files" },
      includes: [{ fragment: FILES }, { fragment: S3 }],
    },
  ],
  fragments: [
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: FILES,
        version: "0.1.0",
        name: "Files",
        description:
          "Browse, create, rename, move and delete files in the browser's storage, and open them in the editors other fragments contribute.",
        engines: { platform: "^0.1.0" },
        aspects: { client: {} },
      },
      snapshot: snapshot([]),
    },
    {
      manifest: {
        $schema:
          "../../node_modules/@statewalker/kernel-legacy.core/schemas/fragment.v1.schema.json",
        id: S3,
        version: "0.1.0",
        name: "S3 Storage",
        description:
          "Mount buckets of Amazon S3 and S3-compatible stores (MinIO, RustFS, R2) in the Explorer, their keys kept in the vault.",
        engines: { platform: "^0.1.0" },
        requires: { [FILES]: "^0.1.0" },
        aspects: { server: {}, client: {} },
      },
      snapshot: snapshot(S3_COMMANDS),
    },
  ],
};
