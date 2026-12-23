// What the explorer shows of an image in its details (statewalker/statewalker-root#1075): its
// format, its dimensions, and the image itself. Its header is read for that, so a list is told
// nothing.

import { provide, type Workspace } from "@statewalker/core.sdk";
import {
  type Field,
  FileContent,
  FileFields,
  FilePreview,
  type InfoAsked,
  type Preview,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { formatOf, headerOf, IMAGES, meta } from "./meta.js";
import { FILES } from "./texts.js";

/** The largest image shown as its own preview (bytes): the page reads all of it. */
export const MAX_PREVIEW = 20 * 1024 * 1024;

/** The images among `uris`, when their details are asked for. */
const imagesOf = (workspace: Workspace, uris: readonly string[], { detailed }: InfoAsked) =>
  detailed
    ? uris
        .map((uri) => workspace.resource(uri))
        .filter((resource) => resource.path && IMAGES.includes(resource.mime))
    : [];

export const fileInfo = () => [
  provide(FileFields, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const images = imagesOf(workspace, uris, asked);
        const out: Record<string, Field[]> = {};
        if (!images.length) return out;
        const t = await workspace.require(L10n).translator(ID);
        const field = (name: "format" | "dimensions", value: string): Field => ({
          id: `${ID}/${name}`,
          title: t(`files.${name}`, FILES[`files.${name}`]),
          value,
        });
        for (const resource of images) {
          const { format, width, height } = await meta(resource);
          if (!format) continue;
          out[resource.uri] = [
            field("format", format),
            ...(width && height ? [field("dimensions", `${width} × ${height}`)] : []),
          ];
        }
        return out;
      },
    }),
  }),
  provide(FilePreview, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, asked) {
        const out: Record<string, Preview> = {};
        for (const resource of imagesOf(workspace, uris, asked)) {
          const { files, path } = resource.require(FileContent);
          const stats = await files.stats(path);
          const size = stats?.kind === "file" ? stats.size : 0;
          if (size > 0 && size <= MAX_PREVIEW && formatOf(await headerOf(resource, 16)))
            out[resource.uri] = { uri: resource.uri, mime: resource.mime };
        }
        return out;
      },
    }),
  }),
];
