// PeerShare's commands, for the views, the menus and the JSON API. None is exposed to agents.
// A refused Service says why in the interface language (`refusal.<reason>`).

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddService,
  EditService,
  GetSharer,
  GUEST_TYPE,
  guestView,
  ID,
  RemoveService,
  type ServiceDraft,
  SetDefault,
  SetName,
  SHARER_TYPE,
  ShowGuest,
  ShowSharer,
  sharerView,
  ToggleService,
} from "./api.js";
import type { Link } from "./server.js";
import type { Refusal } from "./services.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** The English of each refusal; the sidecar translates `refusal.<reason>`. */
export const REFUSALS: Record<Refusal, string> = {
  "needs-name": "A Service needs a name",
  "unknown-kind": "Choose how the Service is reached",
  "unknown-service": "No such Service",
  "not-a-url": "The address is not a URL",
  "not-http": "The address must start with http:// or https://",
  "needs-https": "A website must use https://",
  "needs-domain-name": "A website needs a domain name, not an address",
  "local-needs-bridge": "Something on this computer or network is shared through the local proxy",
  "remote-is-direct": "A website with a domain name is shared as a website",
  "not-local": "The local proxy reaches only this computer and its network",
};

/** Whose Sharer a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** A refusal from the server half, in the interface language; any other error as it is. */
async function said<T>(workspace: Workspace, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    const message = String((e as Error)?.message ?? e);
    const reason = Object.keys(REFUSALS).find((r) => message.includes(r)) as Refusal | undefined;
    if (!reason) throw e;
    const t = await textsOf(workspace);
    throw new Error(t(`refusal.${reason}`, REFUSALS[reason]));
  }
}

/** After a change: the member's Sharer view reads again, if open. */
export async function refresh(workspace: Workspace, user: string) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(sharerView(user)))
    views.reload(sharerView(user)).catch(() => {
      // closed meanwhile
    });
}

const draftOf = (input: ServiceDraft): ServiceDraft => ({
  name: String(input.name ?? ""),
  kind: String(input.kind ?? "") as ServiceDraft["kind"],
  target: String(input.target ?? ""),
  ...(input.isDefault === undefined ? {} : { isDefault: Boolean(input.isDefault) }),
});

export const commands = (f: Link) => {
  /** Runs a change of the caller's Sharer, then redraws the caller's Sharer view. */
  const change =
    <A, R>(fn: (user: string, args: A) => Promise<R>) =>
    async (scope: CommandScope, args: A) => {
      const user = whose(scope);
      const result = await said(scope.workspace, () => fn(user, args));
      await refresh(scope.workspace, user);
      return result;
    };
  return [
    command(GetSharer, async (scope) => f.server.sharer(whose(scope)), "PeerShare"),
    command(
      SetName,
      change((user, { name }) => f.server.setName(user, String(name ?? ""))),
      "Set the Sharer's Name",
    ),
    command(
      AddService,
      change((user, args) => f.server.add(user, draftOf(args))),
      "Add a Shared Service",
    ),
    command(
      EditService,
      change((user, args) => f.server.edit(user, String(args.id), draftOf(args))),
      "Edit a Shared Service",
    ),
    command(
      RemoveService,
      change((user, { id }) => f.server.remove(user, String(id))),
      "Remove a Shared Service",
    ),
    command(
      ToggleService,
      change((user, { id, enabled }) => f.server.toggle(user, String(id), Boolean(enabled))),
      "Show or Hide a Shared Service",
    ),
    command(
      SetDefault,
      change((user, { id }) => f.server.setDefault(user, String(id))),
      "Make a Service the Default",
    ),
    command(
      ShowSharer,
      async (scope) => {
        const user = whose(scope);
        return {
          surfaceId: await scope.workspace
            .require(Views)
            .open({ id: sharerView(user), type: SHARER_TYPE, params: { user } }),
        };
      },
      "PeerShare",
    ),
    command(
      ShowGuest,
      async (scope) => {
        const user = whose(scope);
        return {
          surfaceId: await scope.workspace
            .require(Views)
            .open({ id: guestView(user), type: GUEST_TYPE, params: { user } }),
        };
      },
      "PeerShare Invite",
    ),
  ];
};

export const menus = () => [
  menu(ShowSharer, { menu: "view", title: "PeerShare", group: "5", icon: "share-2" }),
  menu(ShowGuest, { menu: "view", title: "PeerShare Invite", group: "5", icon: "link" }),
];
