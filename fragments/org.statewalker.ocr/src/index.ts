// Text recognition: the text of pictures, and of a PDF's scanned pages for org.statewalker.pdf, by
// Tesseract. The runtime half gives what is known at once, and a job reads the rest (recognition.ts);
// the server part keeps the texts and runs Tesseract in a Worker of its own (server.ts). A picture
// is then a document like any other: `read-document`, the search and the wiki read it.

import { adapter, defineFragment, Jobs, provide, setting } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  documentOf,
  readBytes,
  Unreadable,
} from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, PICTURES, RECOGNIZE, TextRecognition, type TextRecognitionApi } from "./api.js";
import { ocrHelp } from "./help.js";
import { LIMITS } from "./limits.js";
import { part, recognize } from "./recognition.js";
import type { RecognizerApi, server } from "./server.js";
import { Recognizer } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Text recognition",
  requires: [FileContent, Jobs, L10n],
  bindings: { loader: true, shipped: true },
  settings: { [RECOGNIZE]: true },
  steps: {
    // only the runtime starts the job: it reads files whoever asked for them may not see
    part: ({ workspace, caller }) => {
      if (caller) throw new Error("Text is recognized by the runtime's own job");
      return part(workspace, workspace.requireFor(Recognizer, undefined));
    },
  },
  contributes: [
    adapter<RecognizerApi, typeof server>(Recognizer, (f) => {
      const { server } = f.asRuntime();
      return {
        find: (wanted) => server.find(wanted),
        start: (title, ended) => server.start(title, ended),
        turn: () => server.turn(),
        read: (key, bytes, limits) => server.read(key, bytes, limits),
        told: (key) => server.told(key),
        forget: (uri, key) => server.forget(uri, key),
      };
    }),
    adapter<TextRecognitionApi>(TextRecognition, (f) => ({
      read: async (file) =>
        (await f.setting(RECOGNIZE)) === false
          ? undefined
          : recognize(f.workspace, f.workspace.requireFor(Recognizer, undefined), file),
    })),
    provide(MarkdownAdapter, {
      level: "resource",
      mime: [...PICTURES],
      extensions: [".png", ".jpg", ".jpeg"],
      create: (resource) => ({
        async document() {
          const bytes = await readBytes(resource.require(FileContent), LIMITS.size);
          if (!bytes) return undefined;
          const recognition = resource.mount.workspace.requireFor(TextRecognition, undefined);
          const found = await recognition.read({ uri: resource.uri, bytes, kind: "picture" });
          if (found?.pending) throw new Unreadable("recognizing");
          const paragraphs = found?.pages.flatMap(([, texts]) => texts) ?? [];
          // most pictures hold no text: that is no failure to tell of
          if (!paragraphs.length) throw new Unreadable("not-text");
          const blocks = (key: () => string) =>
            paragraphs.map((text) => ({
              _type: "block" as const,
              _key: key(),
              style: "normal",
              markDefs: [],
              children: [{ _type: "span" as const, _key: key(), text, marks: [] }],
            }));
          return documentOf([
            {
              key: "picture",
              title: resource.path.split("/").pop() ?? "",
              level: 1,
              place: {},
              blocks,
              markdown() {
                let n = 0;
                return blocksToMarkdown(blocks(() => `${n++}`));
              },
            },
          ]);
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => ocrHelp }) }),
    setting({
      key: RECOGNIZE,
      group: "search",
      title: "Recognize text in pictures and scans",
      description:
        "Reads the text of pictures and scanned PDF pages, so that they are found. It works in the background, on this application's own host. It holds for files read from now on.",
      type: "boolean",
    }),
  ],
  // its job that has not ended, read once the runtime wakes: reading it asks its Workflow's engine
  // where it stands, which wakes an engine that did not go on by itself after a host restart
  start: ({ workspace }) => {
    if (!workspace.registry.has(Jobs.id)) return;
    const jobs = workspace.require(Jobs);
    void jobs
      .list()
      .then((all) =>
        Promise.all(
          all
            .filter((job) => job.fragment === ID && job.ended === undefined)
            .map((job) => jobs.get(job.id).catch(() => undefined)),
        ),
      )
      .catch((e) => console.error(`${ID}: its jobs were not read:`, e));
  },
});
