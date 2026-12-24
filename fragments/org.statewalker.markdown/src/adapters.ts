// Pure views over another fragment's content: these adapters read `FileContent` (the files
// fragment, through its api.ts) in the runtime's process, so the markdown instance wakes only for
// its own data (the recent list).

import { adapter, declare, forward, provide, type Resource } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { decodeText, markdownDocument, readBytes } from "@statewalker/system.files/content";
import { type Heading, ID, Outline, RecentNotes } from "./api.js";

export const outline = (resource: Resource) =>
  resource.memo(declare(ID).key("outline"), async () => {
    const md = (await resource.require(FileContent).text()) ?? "";
    return [...md.matchAll(/^(#{1,6})\s+(.*)$/gm)].map(([, hashes = "", text = ""]) => ({
      level: hashes.length,
      text,
      label: `${"  ".repeat(hashes.length - 1)}${text}`,
    }));
  });

export const adapters = () => [
  provide(Outline, {
    level: "resource",
    mime: ["text/markdown"],
    create: (resource) => ({
      headings: async (): Promise<Heading[]> =>
        (await outline(resource)).map(({ level, text }) => ({ level, text })),
    }),
  }),
  // a note as a document: a section for each of its headings, in Portable Text or as it is written
  provide(MarkdownAdapter, {
    level: "resource",
    mime: ["text/markdown"],
    extensions: [".mdx"],
    create: (resource) => ({
      async document() {
        const bytes = await readBytes(resource.require(FileContent));
        const name = resource.path.split("/").pop() ?? resource.path;
        return bytes && markdownDocument(name, decodeText(bytes));
      },
    }),
  }),
  // the recent notes, as the caller: the server part checks the list for them
  adapter(RecentNotes, forward("list", "opened")),
];
