// The members fragment's runtime half: the access list's commands, each as its caller through the
// runtime's `Members` (which checks and audits every change as the runtime's own `share`), and a
// Team view per member, all A2UI (views.ts). No server part: the list is the runtime's.

import {
  type Ctx,
  command,
  defineFragment,
  fail,
  type MemberGrant,
  Members,
  provide,
  Views,
} from "@statewalker/core.sdk";
import { AuthError, levelOf, roleOf } from "@statewalker/core.sdk/access";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource, Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  CancelInvitation,
  ID,
  INVITATIONS_PANEL,
  INVITATIONS_TYPE,
  INVITE_BUTTON,
  invitationsView,
  LeaveTeam,
  ListInvitations,
  ListMembers,
  type MemberList,
  MembersChanged,
  RemoveMember,
  SetRole,
  ShowInvitations,
  ShowTeam,
  TEAM_TYPE,
  teamView,
} from "./api.js";
import { membersHelp } from "./help.js";
import { teller } from "./told.js";
import { invitationsType, teamType } from "./views.js";

const callerOf = (ctx: Ctx) => (ctx.caller ? { caller: ctx.caller } : {});
/** The caller's user ("" for the runtime's own work). */
const whose = (ctx: Ctx) => (ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : "");

function listOf(ctx: Ctx): MemberList {
  const here = new Set((ctx.get(Views).members?.() ?? []).map((m) => m.user));
  return {
    members: ctx
      .get(Members)
      .list(callerOf(ctx))
      .map(({ name, level, owner }) => ({
        name,
        role: roleOf(level),
        fixed: owner === true,
        here: here.has(name),
      })),
  };
}

const invitationsOf = (ctx: Ctx) => ({
  invitations: ctx
    .get(Members)
    .invites(callerOf(ctx))
    .map(({ id, name, level, by, expires, state, events }) => {
      const last = events.at(-1);
      return {
        id,
        name,
        role: roleOf(level),
        by,
        created: events[0]?.at ?? 0,
        expires,
        state,
        ...(last && last.kind !== "created"
          ? { ended: last.at, ...(last.by ? { endedBy: last.by } : {}) }
          : {}),
      };
    }),
});

/** The grant of `name`, once it is one the caller may change: not the owner's, not their own. */
function changeable(
  ctx: Ctx,
  token: typeof SetRole | typeof RemoveMember,
  name: string,
): MemberGrant | undefined {
  const grant = ctx
    .get(Members)
    .list(callerOf(ctx))
    .find((m) => m.name === name);
  const refuse = (code: "fixed" | "self") =>
    token === SetRole ? fail(SetRole, code, { name }) : fail(RemoveMember, code, { name });
  if (grant?.owner) return refuse("fixed");
  if (name === whose(ctx)) return refuse("self");
  return grant;
}

export default defineFragment({
  id: ID,
  title: "Team",
  // its client half: the Invite button and the Invitations view (client/client.tsx)
  client: { source: "../client/client.tsx", components: [INVITE_BUTTON, INVITATIONS_PANEL] },
  requires: [L10n, Views, Workbench, Members],
  // a change made anywhere (these commands, the runtime's `share`), or a page come or gone
  start: ({ workspace }) => {
    const tell = teller(workspace);
    return workspace.require(Members).onChange(() => {
      void workspace.publish(MembersChanged, {});
      void tell().catch((e) => console.error(`${ID}: the team's news was not told:`, e));
    });
  },
  contributes: [
    command(ListMembers, async (ctx) => listOf(ctx)),
    command(SetRole, async (ctx, { name: given, role }) => {
      const name = given.trim();
      // a name is chosen in small letters: "Bob" is bob, where nobody is called Bob
      for (const as of new Set([name, name.toLowerCase()])) {
        changeable(ctx, SetRole, as);
        try {
          await ctx.get(Members).set(as, levelOf(role), callerOf(ctx));
          return listOf(ctx);
        } catch (e) {
          // on a host whose people sign in with keys, a name nobody has
          if (!(e instanceof AuthError && e.status === 404)) throw e;
        }
      }
      return fail(SetRole, "unknown", { name });
    }),
    command(RemoveMember, async (ctx, { name: given, confirm = true }) => {
      const name = given.trim();
      if (!changeable(ctx, RemoveMember, name)) return fail(RemoveMember, "not-found", { name });
      if (confirm) {
        const answeredBy = whose(ctx);
        const answer = await ctx.get(Workbench).ask({
          ...(answeredBy ? { answeredBy } : {}),
          title: await ctx.t("remove.title", "Remove {name} from the team?", { name }),
          message: await ctx.t(
            "remove.message",
            "{name} loses access at once, on pages already open too. You can add them again.",
            { name },
          ),
          choices: [
            {
              id: "remove",
              label: await ctx.t("view.remove", "Remove"),
              variant: "destructive",
            },
            { id: "cancel", label: await ctx.t("remove.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "remove") return { removed: false };
      }
      await ctx.get(Members).remove(name, callerOf(ctx));
      return { removed: true };
    }),
    command(LeaveTeam, async (ctx, { confirm = true }) => {
      const name = whose(ctx);
      const own = ctx
        .get(Members)
        .list(callerOf(ctx))
        .some((m) => m.owner && m.name === name);
      if (own) return fail(LeaveTeam, "fixed", { name });
      if (confirm) {
        const answer = await ctx.get(Workbench).ask({
          ...(name ? { answeredBy: name } : {}),
          title: await ctx.t("leave.title", "Leave this workspace?"),
          message: await ctx.t(
            "leave.message",
            "You lose access at once, on your other pages too. What you made stays here. To come back, ask an owner to add you again.",
          ),
          choices: [
            { id: "leave", label: await ctx.t("view.leave", "Leave"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("remove.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "leave") return { left: false };
      }
      await ctx.get(Members).leave(callerOf(ctx));
      return { left: true };
    }),
    command(
      ShowTeam,
      async (ctx) => {
        const user = whose(ctx);
        return {
          surfaceId: await ctx
            .get(Views)
            .open({ id: teamView(user), type: TEAM_TYPE, params: user ? { user } : {} }),
        };
      },
      { menu: { menu: "view", icon: "users" } },
    ),
    command(ListInvitations, async (ctx) => invitationsOf(ctx)),
    command(CancelInvitation, async (ctx, { id, confirm = true }) => {
      const invite = invitationsOf(ctx).invitations.find((i) => i.id === id);
      if (
        confirm &&
        invite?.state === "waiting" &&
        !(await confirmed(ctx, {
          title: await ctx.t("invite.revoke.title", "Cancel the invite for {name}?", {
            name: invite.name,
          }),
          message: await ctx.t("invite.revoke.message", "Its link no longer works."),
          yes: await ctx.t("invite.revoke.yes", "Cancel Invite"),
        }))
      )
        return invitationsOf(ctx);
      await ctx.get(Members).cancelInvite(id, callerOf(ctx));
      return invitationsOf(ctx);
    }),
    command(ShowInvitations, async (ctx) => {
      const user = whose(ctx);
      return {
        surfaceId: await ctx.get(Views).open({
          id: invitationsView(user),
          type: INVITATIONS_TYPE,
          params: user ? { user } : {},
        }),
      };
    }),
    teamType,
    invitationsType,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => membersHelp }) }),
  ],
});
