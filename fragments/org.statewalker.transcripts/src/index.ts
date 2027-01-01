// Recordings to text. The runtime half reads the files and writes the texts as the person or the agent
// who asked; its server part hears them in Workers of its own, which hold nothing but the sound and the
// model, and keeps what was said.

import { adapter, defineFragment, Jobs, provide, setting } from "@statewalker/core.sdk";
import { resume } from "@statewalker/fragment.ocr/background";
import { answerRange } from "@statewalker/fragment.ocr/ranges";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID, LISTEN, PLAYER } from "./api.js";
import { commands, steps } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { transcriptsHelp } from "./help.js";
import { background, documentAt, EXTENSIONS, listens } from "./listening.js";
import type { server } from "./server.js";
import {
  Listener,
  type ListenerApi,
  Listening,
  Transcriber,
  type TranscriberApi,
  TranscriptJobs,
  type TranscriptJobsApi,
} from "./tokens.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Transcripts",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: true, shipped: true },
  // its server part asks for ranges of the files
  answer: answerRange,
  settings: { [LISTEN]: true },
  steps,
  client: { source: "../client/client.tsx", components: [PLAYER] },
  // the player's frame, and the ServiceWorker that brings it the file (client/media.ts)
  assets: ["player.html", "player-worker.js"],
  contributes: [
    ...commands(),
    ...views(),
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => transcriptsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<TranscriberApi, typeof server>(Transcriber, (f) => {
      const { server } = f.asRuntime();
      return {
        look: (sound) => server.look(sound),
        hear: (sound, file, limits) => server.hear(sound, file, limits),
        text: (sound) => server.text(sound),
      };
    }),
    // a job is its caller's
    adapter<TranscriptJobsApi, typeof server>(TranscriptJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
    // what waits for the search is heard by the runtime, whoever asked for it
    adapter<ListenerApi, typeof server>(Listener, (f) => {
      const { server } = f.asRuntime();
      return {
        find: (uri, hash) => server.find(uri, hash),
        listen: (key, file, limits) => server.listen(key, file, limits),
        phrases: (hash, known) => server.phrases(hash, known),
        changed: (hash) => server.changed(hash),
        start: (title, ended) => server.begin(title, ended),
        turn: () => server.turn(),
        told: (key) => server.told(key),
        later: (key) => server.later(key),
        waits: () => server.waits(),
        forget: (uri, key) => server.forget(uri, key),
      };
    }),
    adapter(Listening, (f) => ({ on: async () => (await f.setting(LISTEN)) !== false })),
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: EXTENSIONS,
      create: (resource) => ({
        document: () => documentAt(resource.mount.workspace, resource.uri),
      }),
    }),
    setting({
      key: LISTEN,
      group: "search",
      title: "Listen to recordings and videos",
      description:
        "Hears what is said in recordings and videos, so that it is found and the assistant can read it. It works in the background, on this application's own host, one recording after the other, and takes about half the time each lasts.",
      type: "boolean",
    }),
  ],
  // recordings that wait when the runtime wakes: their job goes on, or another is started
  start: ({ workspace }) => {
    const go = async () => {
      if (workspace.registry.has(Jobs.id) && (await listens(workspace)))
        await resume(workspace, background(workspace));
    };
    void go().catch((e) => console.error(`${ID}: the recordings that wait were not looked at:`, e));
  },
});
