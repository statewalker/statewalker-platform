// The base maps' runtime half: their commands, the adapter that maps of other fragments are drawn
// through, and the view where a region is chosen and downloaded.

import {
  adapter,
  command,
  defineFragment,
  type Failed,
  fail,
  isFailed,
  Jobs,
  provide,
  Settings,
  setting,
  settingsGroup,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { JobsChanged } from "@statewalker/system.jobs/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  ASSETS,
  BASE_MAPS,
  BaseMaps,
  type BaseMapsApi,
  BaseMapsChanged,
  BaseMapsView,
  DownloadRegion,
  FindArea,
  HEIGHTS,
  ID,
  ListRegions,
  type NotPlanned,
  PlanRegion,
  type Region,
  RemoveRegion,
  SETTINGS,
  ShowBaseMaps,
  SOURCE,
} from "./api.js";
import { help } from "./help.js";
import { LABELS, type Label } from "./labels.js";
import type { Given, server } from "./server.js";

/** An address of their own that the application's owner chose, or the application itself. What the
 * workspace's settings say is no address to go to: whoever edits the application may write them, while
 * what comes from there is everybody's on this server. */
async function addressIn(workspace: Workspace, name: string): Promise<string> {
  const { user, application } = await workspace.require(Settings).inspect(`${ID}/${name}`);
  const own = user ?? application;
  return typeof own === "string" ? own.trim() : "";
}

/** What a download says when it can't go on, in the caller's language. */
async function textsOf(workspace: Workspace, caller?: string) {
  const t = await workspace.requireFor(L10n, caller).translator(ID);
  return {
    title: t("job.title", "Base map: {name}", { name: "{name}" }),
    texts: {
      changed: t(
        "job.changed",
        "The map of the world at {host} is a newer one now. Start the download again.",
        { host: "{host}" },
      ),
      refused: t("job.refused", "{host} did not give the map of the world (answer {status}).", {
        host: "{host}",
        status: "{status}",
      }),
      whole: t("job.whole", "{host} gives files as a whole only.", { host: "{host}" }),
    },
  };
}

/** Fails as the command declares it. */
const refuse = (token: { id: string }, answer: Failed<string, unknown>): never => {
  const { code, data } = answer["~failed"];
  return fail(token as unknown as typeof DownloadRegion, code as "empty", (data ?? {}) as object);
};

export default defineFragment({
  id: ID,
  title: "Base maps",
  settings: { [SOURCE]: "", [ASSETS]: "", [HEIGHTS]: "" },
  requires: [L10n, Views],
  bindings: { bigFiles: true },
  client: { source: "../client/client.tsx", components: [BASE_MAPS] },
  contributes: [
    adapter<BaseMapsApi, typeof server>(BaseMaps, (f) => {
      const { server, workspace, caller } = f;
      const given = async (): Promise<Given> => {
        const [source, assets, heights, said] = await Promise.all([
          addressIn(workspace, SOURCE),
          addressIn(workspace, ASSETS),
          addressIn(workspace, HEIGHTS),
          textsOf(workspace, caller),
        ]);
        return {
          ...said,
          ...(source && { source }),
          ...(assets && { assets }),
          ...(heights && { heights }),
        };
      };
      return {
        drawn: () => server.drawn(),
        areas: (text, rows) => server.areas(text, rows),
        may: () => server.may(),
        remove: (id) => server.remove(id),
        plan: async (wanted) => server.plan(wanted, await given()),
        download: async (wanted) => server.download(wanted, await given()),
        async list() {
          const regions = await server.list();
          if (!regions.some((r) => r.job)) return regions;
          const jobs = await workspace.requireFor(Jobs, caller).list({ caller });
          return regions.map(({ job: id, ...region }): Region => {
            // another application's job, or somebody else's, is not theirs to follow
            const job = jobs.find((j) => j.id === id);
            if (!job) return region;
            const { done = 0, total = 0 } = job.progress ?? {};
            return { ...region, job: job.id, ...(total ? { done: done / total } : {}) };
          });
        },
      };
    }),

    command(ShowBaseMaps, async (ctx) => ({ surfaceId: await ctx.get(Views).open(BaseMapsView) }), {
      menu: { menu: "view", icon: "map" },
    }),
    command(ListRegions, async (ctx) => {
      const maps = ctx.get(BaseMaps);
      const [regions, may] = await Promise.all([maps.list(), maps.may()]);
      return { regions, ...may };
    }),
    command(FindArea, async (ctx, { text, rows }) => ({
      areas: await ctx.get(BaseMaps).areas(text, rows),
    })),
    command(PlanRegion, async (ctx, wanted) => {
      const plan = await ctx.get(BaseMaps).plan(wanted);
      return isFailed(plan) ? refuse(PlanRegion, plan as NotPlanned) : plan;
    }),
    command(DownloadRegion, async (ctx, wanted) => {
      const made = await ctx.get(BaseMaps).download(wanted);
      return isFailed(made) ? refuse(DownloadRegion, made as NotPlanned) : made;
    }),
    command(RemoveRegion, async (ctx, { id, confirm = true }) => {
      const maps = ctx.get(BaseMaps);
      const region = (await maps.list()).find((r) => r.id === id && r.state === "ready");
      if (!region) fail(RemoveRegion, "not-found", { id });
      if (!(await maps.may()).remove) fail(RemoveRegion, "not-a-keeper", {});
      const sure =
        !confirm ||
        (await confirmed(ctx, {
          title: await ctx.t("remove.title", 'Delete the base map "{name}"?', region),
          message: await ctx.t(
            "remove.message",
            "Every user of this server draws maps on it. It can be downloaded again.",
          ),
          yes: await ctx.t("remove.yes", "Delete"),
        }));
      if (!sure) return { removed: false };
      const removed = await maps.remove(id);
      if (isFailed(removed)) refuse(RemoveRegion, removed);
      return { removed: true };
    }),

    // what it shows is asked for by the page, as its member: what they may do is their own
    viewType({
      type: BaseMapsView.type,
      title: "Base maps",
      icon: "map",
      on: [BaseMapsChanged, JobsChanged],
      data: ["labels", "drawn", "turn"],
      async load({ data }, ctx) {
        data.labels = Object.fromEntries(
          await Promise.all(
            (Object.keys(LABELS) as Label[]).map(async (key) => [
              key,
              await ctx.t(`view.${key}`, LABELS[key]),
            ]),
          ),
        );
        data.drawn = await ctx.get(BaseMaps).drawn();
        data.turn = Number(data.turn ?? 0) + 1;
      },
      components: () => [{ id: "root", component: BASE_MAPS }],
    }),

    provide(HelpSource, { level: "workspace", create: () => ({ help: () => help }) }),

    settingsGroup({ id: SETTINGS, title: "Base maps", icon: "map", order: 60 }),
    // the owner's alone (their profile, the user scope): see `addressIn`
    setting({
      key: SOURCE,
      scope: "user",
      group: SETTINGS,
      title: "Map of the world",
      description:
        "The address of a PMTiles file that regions are copied from. Empty: the newest one of Protomaps",
      type: "string",
    }),
    setting({
      key: ASSETS,
      scope: "user",
      group: SETTINGS,
      title: "Fonts and icons",
      description:
        "The address of a copy of Protomaps' basemaps-assets, which fonts and icons are taken from. Empty: theirs",
      type: "string",
    }),
    setting({
      key: HEIGHTS,
      scope: "user",
      group: SETTINGS,
      title: "Heights of the ground",
      description:
        "The address of a PMTiles file with pictures of heights (Terrarium). Empty: Mapterhorn's",
      type: "string",
    }),
  ],
});
