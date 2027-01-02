// Text recognition: the text of pictures, and of a PDF's scanned pages for org.statewalker.pdf, by
// Tesseract. The runtime half gives what is known at once, and a job reads the rest (recognition.ts);
// the server part keeps the texts and runs Tesseract in a Worker of its own (server.ts). A picture
// is then a document like any other: `read-document`, the search and the wiki read it.

import { adapter, defineFragment, Jobs, provide, setting } from "@statewalker/core.sdk";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { blocksToMarkdown, documentOf, Unreadable } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { ID, PICTURES, RECOGNIZE, TextRecognition, type TextRecognitionApi } from "./api.js";
import { part, resume } from "./background.js";
import { ocrHelp } from "./help.js";
import { answerRange } from "./ranges.js";
import { places, prepare, recognize, waiting } from "./recognition.js";
import type { RecognizerApi, server } from "./server.js";
import { Recognizer } from "./tokens.js";

export default defineFragment({
  id: ID,
  title: "Text recognition",
  requires: [FileContent, Jobs, L10n],
  bindings: { loader: "own", shipped: true },
  settings: { [RECOGNIZE]: true },
  steps: {
    // only the runtime starts the job: it reads files whoever asked for them may not see
    part: ({ workspace, caller }) => {
      if (caller) throw new Error("Text is recognized by the runtime's own job");
      return part(workspace, waiting(workspace, workspace.requireFor(Recognizer, undefined)));
    },
  },
  contributes: [
    adapter<RecognizerApi, typeof server>(Recognizer, (f) => {
      const { server } = f.asRuntime();
      return {
        languages: () => server.languages(),
        find: (wanted) => server.find(wanted),
        prepare: (wanted) => server.prepare(wanted),
        places: (wanted) => server.places(wanted),
        start: (title, ended) => server.start(title, ended),
        turn: () => server.turn(),
        read: (key, file, limits) => server.read(key, file, limits),
        told: (key) => server.told(key),
        later: (key) => server.later(key),
        waits: () => server.waits(),
        forget: (uri, key) => server.forget(uri, key),
      };
    }),
    adapter<TextRecognitionApi>(TextRecognition, (f) => ({
      read: async (file) =>
        (await f.setting(RECOGNIZE)) === false
          ? undefined
          : recognize(f.workspace, f.workspace.requireFor(Recognizer, undefined), file),
      prepare: (file) => prepare(f.workspace, f.workspace.requireFor(Recognizer, undefined), file),
      places: (file) => places(f.workspace, f.workspace.requireFor(Recognizer, undefined), file),
    })),
    provide(MarkdownAdapter, {
      level: "resource",
      mime: [...PICTURES],
      extensions: [".png", ".jpg", ".jpeg"],
      create: (resource) => ({
        async document() {
          if (!(await resource.require(FileContent).exists())) return undefined;
          const recognition = resource.mount.workspace.requireFor(TextRecognition, undefined);
          const found = await recognition.read({ uri: resource.uri, kind: "picture" });
          // turned off, or the application ships no languages: what it holds is not known
          if (!found) throw new Unreadable("not-on-this-host");
          if (found.pending) throw new Unreadable("recognizing");
          const paragraphs = found.pages.flatMap(([, texts]) => texts);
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
      lacks: {
        text: "This application has no languages for it: no text is recognized here.",
        when: async (workspace) =>
          !(await workspace.requireFor(Recognizer, undefined).languages()).length,
      },
      type: "boolean",
    }),
  ],
  // its server part reads the files by ranges
  answer: answerRange,
  // files that wait when the runtime wakes: their job goes on, or another is started
  start: ({ workspace }) => {
    void resume(workspace, waiting(workspace, workspace.requireFor(Recognizer, undefined))).catch(
      (e) => console.error(`${ID}: the files that wait were not looked at:`, e),
    );
  },
});
