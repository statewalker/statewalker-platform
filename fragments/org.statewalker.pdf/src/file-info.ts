// A PDF's preview in the explorer: the page draws its first page (client/first-page.ts), so it is
// told here only that there is one.

import { provide } from "@statewalker/core.sdk";
import { FileContent, FilePreview, type Preview } from "@statewalker/system.files/api";
import { PDF } from "./api.js";

/** The largest PDF with a preview (bytes): the page reads all of it. */
export const MAX_PREVIEW = 20 * 1024 * 1024;

export const fileInfo = () => [
  provide(FilePreview, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, { detailed }) {
        const out: Record<string, Preview> = {};
        if (!detailed) return out;
        for (const uri of uris) {
          const resource = workspace.resource(uri);
          if (!resource.path || resource.mime !== PDF) continue;
          const { files, path } = resource.require(FileContent);
          const stats = await files.stats(path);
          const size = stats?.kind === "file" ? stats.size : 0;
          if (size > 0 && size <= MAX_PREVIEW) out[uri] = { uri, mime: PDF };
        }
        return out;
      },
    }),
  }),
];
