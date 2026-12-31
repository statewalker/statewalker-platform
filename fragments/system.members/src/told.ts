// What members hear of the team, each in their own bell and once: whoever invited a person, how
// they answered; a member, that somebody changed what they may do here.

import { Members, type Workspace } from "@statewalker/core.sdk";
import { roleOf } from "@statewalker/core.sdk/access";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, ShowTeam } from "./api.js";

/** An answer older than this (ms) when it is heard of is no news. */
const NEW = 60_000;

/** The roles as this wake found them, and the invites told of. */
interface Known {
  roles: Map<string, string>;
  told: Set<string>;
}

const rolesIn = (workspace: Workspace) =>
  new Map(
    workspace
      .require(Members)
      .list()
      .map((m) => [m.name, roleOf(m.level)]),
  );

/** Tells the news since it was last asked, for as long as the runtime is awake. */
export function teller(workspace: Workspace): () => Promise<void> {
  const known: Known = { roles: rolesIn(workspace), told: new Set() };
  return async () => {
    const before = known.roles;
    known.roles = rolesIn(workspace);
    const changed = [...known.roles].filter(
      ([name, role]) => before.has(name) && before.get(name) !== role,
    );
    const answered = workspace
      .require(Members)
      .invites()
      .filter(({ id, state, events }) => {
        const isNew = Date.now() - (events.at(-1)?.at ?? 0) < NEW;
        return (state === "accepted" || state === "declined") && isNew && !known.told.has(id);
      });
    for (const { id } of answered) known.told.add(id);
    if (!changed.length && !answered.length) return;
    const t = await workspace.require(L10n).translator(ID);
    const workbench = workspace.require(Workbench);
    for (const { id, name, by, state } of answered)
      workbench.notify(
        "info",
        state === "accepted"
          ? t("told.joined", "{name} joined this workspace.", { name })
          : t("told.declined", "{name} declined your invitation.", { name }),
        {
          user: by,
          key: `${ID}/invite/${id}`,
          actions: [{ label: t("told.team", "Show the team"), command: ShowTeam.id }],
        },
      );
    for (const [name, role] of changed)
      workbench.notify(
        "info",
        role === "viewer"
          ? t("told.viewer", "You can now read this workspace, and no longer change it.")
          : role === "editor"
            ? t("told.editor", "You can now change what is in this workspace.")
            : t("told.owner", "You are now an owner of this workspace."),
        { user: name, key: `${ID}/role` },
      );
  };
}
