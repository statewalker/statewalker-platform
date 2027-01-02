// The maps' runtime half: their commands and the views of their files. It has no server part: a map is
// its file, and what it is drawn on belongs to org.statewalker.map-archives and
// org.statewalker.geo-layers.

import {
  command,
  defineFragment,
  type Failed,
  fail,
  isFailed,
  provide,
  Views,
} from "@statewalker/core.sdk";
import { GeoLayers } from "@statewalker/fragment.geo-layers/api";
import { BaseMaps } from "@statewalker/fragment.map-archives/api";
import { OpenResource } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { ChangeMap, ID, MAP_EDITOR, MAP_NOTE, NewMap, ReadMap } from "./api.js";
import { help } from "./help.js";
import type { MapFile } from "./map-file.js";
import { changeMap, fileOf, firstFolder, newMap, readMap } from "./maps.js";
import { views } from "./views.js";

/** Fails as the command declares it. */
const refuse = (token: { id: string }, answer: unknown): never => {
  const { code, data } = (answer as Failed<string, object>)["~failed"];
  return fail(token as typeof ChangeMap, code as "not-found", data as { file: string });
};

export default defineFragment({
  id: ID,
  title: "Maps",
  requires: [L10n, Views, BaseMaps, GeoLayers],
  client: { source: "../client/client.tsx", components: [MAP_EDITOR, MAP_NOTE] },
  contributes: [
    command(
      NewMap,
      async (ctx, { file, places, ...wanted }) => {
        let uri = file;
        if (!uri) {
          const folder = firstFolder(ctx);
          const nobody = () => fail(NewMap, "no-name", {});
          if (!folder) return nobody();
          const answer = await ctx
            .get(Workbench)
            .ask({
              title: await ctx.t("new.title", "New Map"),
              inputs: [{ name: "name", label: await ctx.t("new.name", "Name"), value: "" }],
              choices: [
                { id: "ok", label: await ctx.t("new.make", "Make"), variant: "primary" },
                { id: "cancel", label: await ctx.t("new.cancel", "Cancel") },
              ],
            })
            .catch((e: { code?: string; message?: string }) =>
              e?.code === "unavailable" || String(e?.message).startsWith("unavailable")
                ? nobody()
                : Promise.reject(e),
            );
          const name = String(answer.values.name ?? "").trim();
          if (answer.choice !== "ok" || !name) return { cancelled: true };
          uri = fileOf(folder, name);
        }
        const made = await newMap(ctx, uri, { ...wanted, ...(places && { put: places }) });
        if (isFailed(made)) return refuse(NewMap, made);
        // who was asked for its name goes on in it
        if (!file) await ctx.command(OpenResource)({ uri });
        const { ids, layers } = made as { ids: string[]; layers: string[] };
        return { file: uri, ids, layers };
      },
      { menu: { menu: "file", group: "new", order: 3, icon: "map" } },
    ),
    command(ReadMap, async (ctx, { file }) => {
      const read = await readMap(ctx, file);
      return isFailed(read) ? refuse(ReadMap, read) : { file, map: (read as MapFile).map };
    }),
    command(ChangeMap, async (ctx, { file, ...change }) => {
      const made = await changeMap(ctx, file, change);
      if (isFailed(made)) return refuse(ChangeMap, made);
      return { file, ...(made as { ids: string[]; layers: string[]; undo: object }) };
    }),
    ...views(),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => help }) }),
  ],
});
