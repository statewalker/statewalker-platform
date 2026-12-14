// Pure views over another fragment's content: these adapters read `FileContent` (the files
// fragment, through its api.ts) in the runtime's process, so the markdown instance wakes only for
// its own data (the recent list).

import { provide } from "../../src/model/fragment.ts";
import type { Resource } from "../../src/model/workspace.ts";
import { FileContent } from "../system.files/api.ts";
import { type Heading, ID, Outline, RecentNotes } from "./api.ts";
import type { Link } from "./server.ts";

export const outline = (resource: Resource) =>
  resource.memo(`${ID}/outline`, async () => {
    const md = (await resource.require(FileContent).text()) ?? "";
    return [...md.matchAll(/^(#{1,6})\s+(.*)$/gm)].map((m) => ({
      level: m[1].length,
      text: m[2],
      label: `${"  ".repeat(m[1].length - 1)}${m[2]}`,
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
