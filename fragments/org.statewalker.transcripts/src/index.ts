// Recordings to text. The runtime half reads the files and writes the texts as the person or the agent
// who asked; its server part hears them in Workers of its own, which hold nothing but the sound and the
// model, and keeps what was said.

import {
  adapter,
  defineFragment,
  Jobs,
  provide,
  setting,
  settingsGroup,
} from "@statewalker/core.sdk";
import { resume } from "@statewalker/fragment.ocr/background";
import { answerRange } from "@statewalker/fragment.ocr/ranges";
import { FileContent, MarkdownAdapter } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ID, LISTEN, PLAYER, SERVICE, SERVICE_KEY_TYPE, SERVICE_SETTINGS } from "./api.js";
import { commands, steps } from "./commands.js";
import { fileActions } from "./file-actions.js";
import { transcriptsHelp } from "./help.js";
import { keys } from "./key.js";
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
import { nameFor } from "./way.js";

export default defineFragment({
  id: ID,
  title: "Transcripts",
  requires: [FileContent, L10n, Workbench],
  bindings: { loader: "own", shipped: true },
  // its server part asks for ranges of the files
  answer: answerRange,
  settings: {
    [LISTEN]: true,
    [SERVICE.kind]: "",
    [SERVICE.address]: "",
    [SERVICE.account]: "",
    [SERVICE.model]: "",
    [SERVICE.search]: false,
  },
  steps,
  client: { source: "../client/client.tsx", components: [PLAYER] },
  // the player's frame, and the ServiceWorker that brings it the file (client/media.ts)
  assets: ["player.html", "player-worker.js"],
  contributes: [
    ...commands(),
    ...views(),
    ...keys(),
    fileActions(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => transcriptsHelp }) }),
    // its server part, as the runtime: what it is lent was read as the caller
    adapter<TranscriberApi, typeof server>(Transcriber, (f) => {
      const { server } = f.asRuntime();
      const by = () => nameFor(f.workspace, "person");
      return {
        look: async (sound) => server.look(sound, await by()),
        hear: (sound, file, limits, by) => server.hear(sound, file, limits, by),
        text: async (sound) => server.text(sound, await by()),
      };
    }),
    // a job is its caller's
    adapter<TranscriptJobsApi, typeof server>(TranscriptJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
    // what waits for the search is heard by the runtime, whoever asked for it
    adapter<ListenerApi, typeof server>(Listener, (f) => {
      const { server } = f.asRuntime();
      const by = () => nameFor(f.workspace, "search");
      return {
        find: async (uri, hash) => server.find(uri, hash, await by()),
        listen: (key, file, limits, by) => server.listen(key, file, limits, by),
        phrases: async (hash, known) =>
          server.phrases(hash, known, await nameFor(f.workspace, "person")),
        changed: (hash) => server.changed(hash),
        start: (title, ended) => server.begin(title, ended),
        turn: async () => server.turn(await by()),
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
        "Hears what is said in recordings and videos, so that it is found and the assistant can read it. It works in the background, on this application's own host, one recording after the other, and takes about half the time each lasts. A speech service does it instead when its own settings say so.",
      type: "boolean",
    }),
    settingsGroup({
      id: SERVICE_SETTINGS,
      title: "Speech service",
      description:
        "A service outside that hears recordings in place of this application's own model: faster, and better in many languages. What it hears leaves this host, and the service may charge for it. Off unless the workspace's owner chooses one.",
      icon: "captions",
      order: 42,
      view: { id: SERVICE_KEY_TYPE, type: SERVICE_KEY_TYPE },
    }),
    // the owner's alone (their profile, the user scope): where recordings and the key go is never a
    // setting an editor of the workspace may write
    setting({
      key: SERVICE.kind,
      group: SERVICE_SETTINGS,
      scope: "user",
      title: "Who hears recordings",
      description: "With a service, the sound of what is transcribed is sent to it",
      type: "choice",
      choices: [
        { value: "", label: "This application's own model" },
        { value: "openai", label: "OpenAI-compatible service" },
        { value: "cloudflare", label: "Cloudflare Workers AI" },
      ],
      order: 1,
    }),
    setting({
      key: SERVICE.address,
      group: SERVICE_SETTINGS,
      scope: "user",
      title: "Address",
      description:
        "Of an OpenAI-compatible service: https://api.openai.com/v1 when empty. It may be a server of your own",
      type: "string",
      order: 2,
    }),
    setting({
      key: SERVICE.account,
      group: SERVICE_SETTINGS,
      scope: "user",
      title: "Cloudflare account",
      description: "The account's ID, for Workers AI",
      type: "string",
      order: 3,
    }),
    setting({
      key: SERVICE.model,
      group: SERVICE_SETTINGS,
      scope: "user",
      title: "Model",
      description:
        "whisper-1 when empty, or @cf/openai/whisper-large-v3-turbo on Workers AI. A model that gives no times makes them less exact",
      type: "string",
      order: 4,
    }),
    setting({
      key: SERVICE.search,
      group: SERVICE_SETTINGS,
      scope: "user",
      title: "Also for the search",
      description:
        "Sends every recording and video of the workspace to the service, in the background, so that the search and the assistant know what is said. When off, this application's own model does that, where it has one",
      type: "boolean",
      order: 5,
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
