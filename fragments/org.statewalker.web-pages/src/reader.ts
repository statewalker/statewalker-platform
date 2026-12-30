// An e-book's reading view: its chapters' titles, and what to say of a book that can't be read. The
// page reads the chapters themselves, as its member (client.ts).

import { declare, provide, type View, viewType } from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { Unreadable } from "@statewalker/system.files/content";
import { EBOOK_READER, type Ebook, ID } from "./api.js";

export const EPUB = { mime: ["application/epub+zip"], extensions: [".epub"] };
const Reader = declare(ID).adapter<View<ViewRef>>("ebook-reader");

export const reader = () => [
  provide(Reader, {
    level: "resource",
    ...EPUB,
    title: "E-book Reader",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(Reader.id, resource.uri) }),
  }),
  viewType({
    type: Reader.id,
    data: ["title", "book"],
    async load({ data, params }, ctx) {
      const resource = ctx.workspace.resource(params.uri);
      data.title = resource.path;
      const book: Ebook = {
        sections: [],
        problem: "",
        labels: {
          chapter: await ctx.t("reader.chapter", "Chapter"),
          previous: await ctx.t("reader.previous", "Previous"),
          next: await ctx.t("reader.next", "Next"),
          start: await ctx.t("reader.start", "Beginning"),
          failed: await ctx.t("reader.failed", "This chapter can't be read."),
        },
        rev: "",
      };
      try {
        const document = await resource.require(MarkdownAdapter).document();
        book.sections = (document?.sections ?? []).map(({ key, title, level }) => ({
          key,
          title,
          level,
        }));
      } catch (e) {
        if (!(e instanceof Unreadable)) throw e;
        book.problem = await ctx.t(
          "reader.unreadable",
          "This book can't be read: it is protected against copying, damaged, or too long.",
        );
      }
      // the same chapters with another text are read again
      const content = resource.require(FileContent);
      const stats = await content.files.stats(content.path);
      if (stats?.kind === "file") book.rev = `${stats.lastModified ?? 0}-${stats.size ?? 0}`;
      data.book = JSON.stringify(book);
    },
    watches: watchesOwn,
    components: ({ params }) => [
      column("root", ["head", "book"]),
      ...editorHead(bind("/title")),
      {
        id: "book",
        component: EBOOK_READER,
        uri: params.uri,
        book: bind("/book"),
      },
    ],
  }),
];
