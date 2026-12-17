// PeerShare's two view types: a member's Sharer view and a member's Guest view (the member in
// `params.user`). Each is one component of the client half, which draws the object's whole data
// model; the Sharer view's actions run the commands, and a refusal shows as `status`. The mesh
// itself runs in the page that draws the view: the data model gives it the Services, the relay and
// the page Invites open.

import { type RuntimeApi, viewType, type Workspace } from "@statewalker/core.kernel";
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
  ToggleService,
} from "./api.js";
import { textsOf } from "./commands.js";
import type { Link } from "./server.js";
import { TEXTS } from "./texts.js";

/** What an action of a view type gets. */
type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await textsOf(workspace);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** The relay's multiaddrs: one per line or comma separated. */
export const relayAddrsOf = (relay: unknown): string[] =>
  String(relay ?? "")
    .split(/[\s,]+/)
    .map((a) => a.trim())
    .filter(Boolean);

async function meshOf(f: Link, workspace: Workspace) {
  return {
    relayAddrs: relayAddrsOf(await f.setting(workspace, "relay")),
    invitePage: String((await f.setting(workspace, "invite-page")) ?? ""),
  };
}

const draftOf = (input: Record<string, unknown>): ServiceDraft => ({
  name: String(input.name ?? ""),
  kind: String(input.kind ?? "") as ServiceDraft["kind"],
  target: String(input.target ?? ""),
  ...(input.isDefault === undefined ? {} : { isDefault: Boolean(input.isDefault) }),
});

export const views = (f: Link) => {
  /** Runs an action's command; a refusal shows as the view's `status`. */
  const acting =
    (fn: (run: RuntimeApi["run"], input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, scope }: ActionContext) => {
      try {
        await fn(scope.runtime.run.bind(scope.runtime), (input ?? {}) as Record<string, unknown>);
        object.data.status = "";
      } catch (e) {
        object.data.status = failure(e);
      }
    };
  return [
    viewType({
      type: SHARER_TYPE,
      data: ["title", "name", "services", "mesh", "labels", "status"],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        const user = String((object.params as { user?: string })?.user ?? "");
        const sharer = await f.server.sharer(user);
        object.data.title = labels["sharer.title"];
        object.data.name = sharer.name;
        object.data.services = sharer.services;
        object.data.mesh = await meshOf(f, workspace);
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
        default: acting((run, input) => run(SetDefault, { id: String(input.id) })),
      },
    }),
    viewType({
      type: GUEST_TYPE,
      data: ["title", "mesh", "labels"],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        object.data.title = labels["guest.title"];
        object.data.mesh = await meshOf(f, workspace);
        object.data.labels = labels;
      },
      components: () => [{ id: "root", component: PEERSHARE_GUEST }],
      actions: {},
    }),
  ];
};
