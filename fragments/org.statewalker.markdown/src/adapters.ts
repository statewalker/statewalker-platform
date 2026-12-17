// Pure views over another fragment's content: these adapters read `FileContent` (the files
// fragment, through its api.ts) in the runtime's process, so the markdown instance wakes only for
// its own data (the recent list).

import type { Resource } from "@statewalker/core.kernel";
import { provide } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { type Heading, ID, Outline, RecentNotes } from "./api.js";
import type { Link } from "./server.js";

export const outline = (resource: Resource) =>
  resource.memo(`${ID}/outline`, async () => {
    const md = (await resource.require(FileContent).text()) ?? "";
    return [...md.matchAll(/^(#{1,6})\s+(.*)$/gm)].map(([, hashes = "", text = ""]) => ({
      level: hashes.length,
      text,
      label: `${"  ".repeat(hashes.length - 1)}${text}`,
    }));
  });

export const adapters = (f: Link) => [
  provide(Outline, {
    level: "resource",
    mime: ["text/markdown"],
    create: (resource) => ({
      headings: async (): Promise<Heading[]> =>
        (await outline(resource)).map(({ level, text }) => ({ level, text })),
    }),
  }),
  provide(RecentNotes, {
    level: "workspace",
    create: () => ({
      list: () => f.server.recent(),
      opened: (uri) => f.server.opened(uri),
    }),
  }),
];
