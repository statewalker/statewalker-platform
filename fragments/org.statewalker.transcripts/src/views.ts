// The player of a recording or a video, with what is said in it: a surface whose component the client
// half draws (client/). The file is named by its `uri`, never its bytes: the page reads the ranges
// its player needs, and asks for what is said by a command (`ReadPhrases`).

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
import { FileContent } from "@statewalker/system.files/api";
import { ID, PLAYER } from "./api.js";
import { hearNow } from "./commands.js";
import { LABELS } from "./labels.js";
import { EXTENSIONS } from "./listening.js";

const Player = declare(ID).adapter<View<ViewRef>>("player");

/** What the browser is told a file is: it looks at the bytes, but not without a type. */
const SOUNDS = /\.(mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac|mka|weba)$/i;

export const views = () => [
  provide(Player, {
    level: "resource",
    extensions: EXTENSIONS,
    title: "Player",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(Player.id, resource.uri) }),
  }),
  viewType({
    type: Player.id,
    data: ["title", "uri", "rev", "sound", "labels"],
    async load(object, ctx) {
      const resource = ctx.workspace.resource(object.params.uri);
      const { files, path } = resource.require(FileContent);
      const stats = await files.stats(path);
      object.data.title = resource.path;
      object.data.uri = resource.uri;
      // never of its bytes, which may be many
      object.data.rev =
        stats?.kind === "file" ? `${stats.size}-${Number(stats.lastModified ?? 0)}` : "";
      object.data.sound = SOUNDS.test(path);
      object.data.labels = Object.fromEntries(
        await Promise.all(
          Object.entries(LABELS).map(async ([key, english]) => [key, await ctx.t(key, english)]),
        ),
      );
    },
    actions: {
      hear: ({ object, ctx }) => hearNow(ctx, object.params.uri),
    },
    watches: watchesOwn,
    components: () => [
      column("root", ["head", "player"]),
      ...editorHead(bind("/title")),
      { id: "player", component: PLAYER },
    ],
  }),
];
