// The Team view, one per member (`params.user`): who may use this workspace, with their role and
// whether they are here now. An owner also gets the form that lets someone in and, on each row
// they may change, the role's switch and Remove. Its components are sent once, when it opens, so
// what depends on the member's role is data: a list with one item, or none, draws the form.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  CancelInvitation,
  INVITATIONS_PANEL,
  INVITATIONS_TYPE,
  INVITE_BUTTON,
  LeaveTeam,
  ListInvitations,
  ListMembers,
  type Member,
  MembersChanged,
  RemoveMember,
  ROLES,
  type Role,
  SetRole,
  ShowInvitations,
  TEAM_TYPE,
} from "./api.js";
import { TEXTS } from "./texts.js";

/** The three roles' names. */
const rolesOf = async (ctx: Ctx): Promise<Record<Role, string>> => ({
  owner: await ctx.t("role.owner", "Owner"),
  editor: await ctx.t("role.editor", "Editor"),
  viewer: await ctx.t("role.viewer", "Viewer"),
});

/** The picker's value: a list of one (A2UI's ChoicePicker), or a string as an API gives. */
const pickedRole = (v: unknown): Role => {
  const role = Array.isArray(v) ? v[0] : v;
  return ROLES.find((r) => r === role) ?? "viewer";
};

/** What `user` may do here now; undefined once they are no longer a member. */
function levelNow(ctx: Ctx, user: string) {
  if (!user) return "admin"; // the runtime's own view
  try {
    return ctx.runtime.member(user).level;
  } catch {
    return undefined;
  }
}

export const teamType = viewType({
  type: TEAM_TYPE,
  title: "Team",
  icon: "users",
  on: [MembersChanged],
  fields: ["name", "role"],
  data: [
    "labels",
    "intro",
    "you",
    "fixed",
    "others",
    "alone",
    "form",
    "status",
    "invites",
    "waiting",
  ],
  async load({ data, fields, params }, ctx) {
    const user = String(params?.user ?? "");
    const level = levelNow(ctx, user);
    const admin = level === "admin";
    const roles = await rolesOf(ctx);
    const you = await ctx.t("view.you", "you");
    const here = await ctx.t("view.here", "here now");
    const make: Record<"editor" | "viewer", string> = {
      editor: await ctx.t("view.make.editor", "Make editor"),
      viewer: await ctx.t("view.make.viewer", "Make viewer"),
    };
    data.labels = {
      name: await ctx.t("view.name", "Name"),
      role: await ctx.t("view.role", "Role"),
      add: await ctx.t("view.add", "Add"),
      adds: await ctx.t(
        "view.adds",
        "Someone who has signed in here before is added by their name; anybody else needs an invitation.",
      ),
      remove: await ctx.t("view.remove", "Remove"),
      leave: await ctx.t("view.leave", "Leave"),
      ...roles,
    };
    data.intro = admin
      ? await ctx.t("view.intro", "Who can open this workspace, and what they can do in it.")
      : await ctx.t("view.readonly", "Only an owner can change this list.");
    const members = level ? (await ctx.command(ListMembers)({})).members : [];
    const line = (m: Member) => {
      const next = m.role === "editor" ? "viewer" : "editor";
      const detail = [roles[m.role], ...(m.name === user ? [you] : []), ...(m.here ? [here] : [])];
      return { name: m.name, detail: detail.join(" · "), next, switch: make[next] };
    };
    const may = (m: Member) => admin && !m.fixed && m.name !== user;
    // the member's own row: they may leave, unless the workspace is theirs. Not offered to a viewer,
    // whose page only reads: the runtime refuses every action of a view there
    const leaves = (m: Member) => m.name === user && !m.fixed && level !== "read";
    data.you = members.filter(leaves).map(line);
    data.fixed = members.filter((m) => !may(m) && !leaves(m)).map(line);
    data.others = members.filter(may).map(line);
    data.alone =
      members.length === 1 ? await ctx.t("view.alone", "Nobody else has access yet.") : "";
    data.form = admin ? [{}] : [];
    data.status ??= "";
    // an owner's: the Invite button's texts, and how many invites wait
    data.invites = admin ? await textsOf(ctx) : null;
    data.waiting = admin
      ? (await ctx.command(ListInvitations)({})).invitations.filter((i) => i.state === "waiting")
          .length
      : 0;
    fields.name ??= "";
    fields.role ??= ["viewer"];
  },
  components: () => [
    column("root", [
      "title",
      "intro",
      "invite",
      "you",
      "fixed",
      "others",
      "alone",
      "form",
      "status",
    ]),
    { id: "invite", component: INVITE_BUTTON },
    text("title", bind("/title"), "h4"),
    text("intro", bind("/intro"), "caption"),
    list("you", "youRow", "/you"),
    row("youRow", ["youName", "youDetail", "leave"]),
    text("youName", bind("name")),
    text("youDetail", bind("detail"), "caption"),
    ...act("leave", bind("/labels/leave"), "leave"),
    list("fixed", "fixedRow", "/fixed"),
    row("fixedRow", ["fixedName", "fixedDetail"]),
    text("fixedName", bind("name")),
    text("fixedDetail", bind("detail"), "caption"),
    list("others", "other", "/others"),
    row("other", ["otherName", "otherDetail", "switch", "remove"]),
    text("otherName", bind("name")),
    text("otherDetail", bind("detail"), "caption"),
    ...act("switch", bind("switch"), "role", { name: bind("name"), role: bind("next") }),
    ...act("remove", bind("/labels/remove"), "remove", { name: bind("name") }),
    text("alone", bind("/alone"), "caption"),
    list("form", "add", "/form"),
    column("add", ["adds", "name", "role", "submit"]),
    text("adds", bind("/labels/adds"), "caption"),
    field("name", bind("/labels/name"), bind("/name")),
    {
      id: "role",
      component: "ChoicePicker",
      label: bind("/labels/role"),
      variant: "mutuallyExclusive",
      options: [...ROLES].reverse().map((r) => ({ label: bind(`/labels/${r}`), value: r })),
      value: bind("/role"),
    },
    row("submit", ["doAdd"]),
    ...act("doAdd", bind("/labels/add"), "add", {}, "primary"),
    text("status", bind("/status"), "caption"),
  ],
  actions: {
    /** Opens the Invitations view, on the page that asks. */
    async invitations({ input, ctx }) {
      const { surfaceId } = await ctx.runtime.run(ShowInvitations, {});
      const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
      ctx.get(Workbench).focusOutput({ surfaceId }, { user, page: input.page as string });
    },
    /** Lets in the name typed, with the role picked; a refusal shows why. */
    async add({ object, ctx }) {
      const role = pickedRole(object.fields.role);
      const name = String(object.fields.name).trim();
      if (!name) {
        object.data.status = await ctx.t("status.noname", "Type a name first.");
        return;
      }
      object.data.status = await give(ctx, name, role, () => {
        object.fields.name = "";
      });
    },
    /** The row's other role. */
    async role({ object, input, ctx }) {
      object.data.status = await give(ctx, String(input.name), pickedRole(input.role));
    },
    /** Asks, then gives up the member's own access: their page closes with it. */
    async leave({ object, ctx }) {
      const r = await ctx.command(LeaveTeam).settle({});
      if (!("value" in r)) object.data.status = r.error.message;
    },
    /** Asks, then takes the row's access back. */
    async remove({ object, input, ctx }) {
      const name = String(input.name);
      const r = await ctx.command(RemoveMember).settle({ name });
      if (!("value" in r)) object.data.status = r.error.message;
      else if (r.value.removed)
        object.data.status = await ctx.t("status.removed", "{name} no longer has access.", {
          name,
        });
    },
  },
});

async function give(ctx: Ctx, name: string, role: Role, done?: () => void): Promise<string> {
  const r = await ctx.command(SetRole).settle({ name, role });
  if (!("value" in r)) return r.error.message;
  done?.();
  return ctx.t("status.role", "{name}: {role}", { name, role: (await rolesOf(ctx))[role] });
}

/** The client half's texts, in the interface language. */
const textsOf = async (ctx: Ctx): Promise<Record<string, string>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)]),
    ),
  );

/** The Invitations view, one per owner (`params.user`): what became of each invite made here. */
export const invitationsType = viewType({
  type: INVITATIONS_TYPE,
  title: "Invitations",
  icon: "users",
  place: [{ beside: TEAM_TYPE, side: "tab" }, { zone: "main" }],
  on: [MembersChanged],
  data: ["labels", "invitations", "error"],
  async load({ data, params }, ctx) {
    const admin = levelNow(ctx, String(params?.user ?? "")) === "admin";
    data.labels = await textsOf(ctx);
    data.invitations = admin ? (await ctx.command(ListInvitations)({})).invitations : [];
    data.error ??= "";
  },
  components: () => [{ id: "root", component: INVITATIONS_PANEL }],
  actions: {
    async cancel({ object, input, ctx }) {
      const r = await ctx.command(CancelInvitation).settle({ id: String(input.id) });
      object.data.error = "value" in r ? "" : r.error.message;
    },
  },
});
