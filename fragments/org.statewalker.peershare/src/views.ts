// PeerShare's two view types: a member's Sharer view and a member's Guest view (the member in
// `params.user`), each with its tab's title and icon. Each is one component of the client half,
// which draws the object's whole data model; the Sharer view's actions run the commands, and a
// refusal shows as `status`. The Sharer view reloads when a Sharer changes (`SharerChanged`). The
// mesh itself runs in the page that draws the view: the data model gives it the Services, the
// relay and the page Invites open.

import type { Ctx, RuntimeApi } from "@statewalker/core.sdk";
import { viewType } from "@statewalker/core.sdk";
import { ShowSettings } from "@statewalker/system.workbench/api";
import {
  AddService,
  EditService,
  GUEST_TYPE,
  PEERSHARE_GUEST,
  PEERSHARE_SHARER,
  RemoveService,
  type ServiceDraft,
  SetDefault,
  SetName,
  SHARER_TYPE,
  SharerChanged,
  Sharers,
  ToggleService,
} from "./api.js";
import { TEXTS } from "./texts.js";

/** What an action of a view type gets. */
type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)]),
    ),
  );
}

/** The relay's multiaddrs: one per line or comma separated. */
export const relayAddrsOf = (relay: unknown): string[] =>
  String(relay ?? "")
    .split(/[\s,]+/)
    .map((a) => a.trim())
    .filter(Boolean);

/** What the page's mesh needs: the relay's multiaddrs and the page Invites open (the fragment's
 * settings). */
async function meshOf(ctx: Ctx) {
  return {
    relayAddrs: relayAddrsOf(await ctx.setting<string>("relay")),
    invitePage: String((await ctx.setting<string>("invite-page")) ?? ""),
  };
}

const draftOf = (input: Record<string, unknown>): ServiceDraft => ({
  name: String(input.name ?? ""),
  kind: String(input.kind ?? "") as ServiceDraft["kind"],
  target: String(input.target ?? ""),
  ...(input.isDefault === undefined ? {} : { isDefault: Boolean(input.isDefault) }),
});

/** Runs an action's command; a refusal shows as the view's `status`. */
const acting =
  (fn: (run: RuntimeApi["run"], input: Record<string, unknown>) => Promise<unknown>) =>
  async ({ object, input, ctx }: ActionContext) => {
    try {
      await fn(ctx.runtime.run.bind(ctx.runtime), (input ?? {}) as Record<string, unknown>);
      object.data.status = "";
    } catch (e) {
      object.data.status = failure(e);
    }
  };

export const views = [
  viewType({
    type: SHARER_TYPE,
    title: "PeerShare",
    icon: "globe",
    on: [SharerChanged],
    data: ["name", "services", "mesh", "labels", "status"],
    async load(object, ctx) {
      const labels = await labelsOf(ctx);
      const user = String((object.params as { user?: string })?.user ?? "");
      const sharer = await ctx.get(Sharers).sharer(user);
      object.data.name = sharer.name;
      object.data.services = sharer.services;
      object.data.mesh = await meshOf(ctx);
      object.data.labels = labels;
      object.data.status ??= "";
    },
    components: () => [{ id: "root", component: PEERSHARE_SHARER }],
    actions: {
      "set-name": acting((run, input) => run(SetName, { name: String(input.name ?? "") })),
      add: acting((run, input) => run(AddService, draftOf(input))),
      edit: acting((run, input) => run(EditService, { id: String(input.id), ...draftOf(input) })),
      remove: acting((run, input) => run(RemoveService, { id: String(input.id) })),
      toggle: acting((run, input) =>
        run(ToggleService, { id: String(input.id), enabled: Boolean(input.enabled) }),
      ),
      /** The settings, where the relay is set. */
      settings: acting((run) => run(ShowSettings, { group: "peershare" })),
      default: acting((run, input) => run(SetDefault, { id: String(input.id) })),
    },
  }),
  viewType({
    type: GUEST_TYPE,
    title: "PeerShare Invite",
    icon: "user-plus",
    data: ["mesh", "labels"],
    async load(object, ctx) {
      object.data.mesh = await meshOf(ctx);
      object.data.labels = await labelsOf(ctx);
    },
    components: () => [{ id: "root", component: PEERSHARE_GUEST }],
    actions: {},
  }),
];
