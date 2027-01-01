// The members fragment's public contract: who may use this app runtime, listed, given a role and
// taken off, the Team view of a member, and what became of the invites made here. The list is the runtime's own access list (its
// `Members` adapter): this fragment keeps nothing. No command is exposed to agents: who may use a
// workspace is a person's decision.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "system.members";
const { change, command, key } = declare(ID);

/** The longest name, in characters. */
export const MAX_NAME = 200;
export const ROLES = ["owner", "editor", "viewer"] as const;

const Name = s.string({
  pattern: /\S/,
  maxLength: MAX_NAME,
  description: `The user's or the team's name (1 to ${MAX_NAME} characters)`,
});
const RoleSchema = s.enum(ROLES, {
  description: "owner (changes who is here), editor (changes content) or viewer (reads)",
});
const MemberSchema = s.object({
  name: s.string({ description: "A user or a team" }),
  role: RoleSchema,
  fixed: s.boolean({ description: "The workspace's own owner: never changed or removed" }),
  here: s.boolean({ description: "Whether a page of theirs is connected now" }),
});
const ListSchema = s.object({ members: s.array(MemberSchema) });

export type Role = (typeof ROLES)[number];
/** Someone who may use this workspace. */
export type Member = Infer<typeof MemberSchema>;
export type MemberList = Infer<typeof ListSchema>;

const Fixed = s.object(
  { name: s.string() },
  { description: '"{name}" owns this workspace: their role cannot be changed' },
);
const Self = s.object(
  { name: s.string() },
  { description: "You cannot change your own access: ask another owner" },
);
const Unknown = s.object(
  { name: s.string() },
  { description: 'Nobody called "{name}" has joined yet: send them an invite link first' },
);

/** Who may use this workspace: its owner, then the others by name. */
export const ListMembers = command("list", {
  title: "Team",
  categories: ["Sharing"],
  tags: ["members.read"],
  access: "read",
  input: {},
  output: ListSchema,
});

/** Lets someone in with a role, or changes their role. */
export const SetRole = command("set-role", {
  title: "Give a role",
  categories: ["Sharing"],
  tags: ["members.manage"],
  access: "admin",
  input: { name: Name, role: RoleSchema },
  output: ListSchema,
  errors: { fixed: Fixed, self: Self, unknown: Unknown },
});

/** Takes someone's access back at once, their open pages included. Asks first on the caller's
 * page, unless `confirm` is false. */
export const RemoveMember = command("remove", {
  title: "Remove from the team",
  categories: ["Sharing"],
  tags: ["members.manage"],
  access: "admin",
  input: {
    name: Name,
    confirm: s.optional(s.boolean({ description: "Ask on the page first (the default)" })),
  },
  output: s.object({ removed: s.boolean({ description: "False when the person said no" }) }),
  errors: {
    fixed: Fixed,
    self: Self,
    "not-found": s.object({ name: s.string() }, { description: '"{name}" is not in the team' }),
  },
});

/** Gives up the caller's own access, their open pages included. Asks first on their page, unless
 * `confirm` is false. */
export const LeaveTeam = command("leave", {
  title: "Leave this workspace",
  categories: ["Sharing"],
  tags: ["members.manage"],
  access: "read",
  input: {
    confirm: s.optional(s.boolean({ description: "Ask on the page first (the default)" })),
  },
  output: s.object({ left: s.boolean({ description: "False when the person said no" }) }),
  errors: { fixed: Fixed },
});

/** Opens the caller's Team view. */
export const ShowTeam = command("show", {
  title: "Team",
  categories: ["Sharing"],
  tags: ["members", "sharing"],
  keywords: [
    "invite",
    "invite someone",
    "add someone",
    "people",
    "members",
    "users",
    "roles",
    "share",
  ],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

const InvitationSchema = s.object({
  id: s.string(),
  name: s.string({ description: "The name the invite gives" }),
  role: RoleSchema,
  by: s.string({ description: "Who made it" }),
  created: s.number({ description: "When it was made (ms since the epoch)" }),
  expires: s.number({ description: "When its link ends (ms since the epoch)" }),
  state: s.enum(["waiting", "accepted", "declined", "expired", "cancelled"]),
  ended: s.optional(s.number({ description: "When it was answered, cancelled or ran out" })),
  endedBy: s.optional(s.string({ description: "Who cancelled it" })),
});
const InvitationsSchema = s.object({ invitations: s.array(InvitationSchema) });
export type Invitation = Infer<typeof InvitationSchema>;

/** The invites made in this workspace and what became of them, the latest first. An invite is made
 * on the host, by an owner's page: no command makes one or tells its link. */
export const ListInvitations = command("invitations", {
  title: "Invitations",
  categories: ["Sharing"],
  tags: ["members.read"],
  access: "admin",
  input: {},
  output: InvitationsSchema,
});

/** Ends an invite nobody answered yet: its link opens nothing any more. */
export const CancelInvitation = command("cancel-invitation", {
  title: "Cancel an invite",
  categories: ["Sharing"],
  tags: ["members.manage"],
  access: "admin",
  input: {
    id: s.string({ description: "The invite's id" }),
    confirm: s.optional(s.boolean({ description: "Ask on the page first (the default)" })),
  },
  output: InvitationsSchema,
});

/** Opens the caller's Invitations view. */
export const ShowInvitations = command("show-invitations", {
  title: "Invitations",
  categories: ["Sharing"],
  tags: ["members"],
  keywords: ["invite", "people", "links"],
  access: "admin",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** An owner's Invitations view (`params.user`). */
export const INVITATIONS_TYPE = key("invitations");
const INVITATIONS_VIEW = "invitations-";
export const invitationsView = (user: string) => `${INVITATIONS_VIEW}${encodeURIComponent(user)}`;
/** The client half's components: the Team view's Invite button, and the Invitations view. */
export const INVITE_BUTTON = "InviteSomeone";
export const INVITATIONS_PANEL = "InvitationsPanel";

/** The list changed, or a member's page connected or left: the open Team views reload. */
export const MembersChanged = change<Record<string, never>>("members-changed");

/** A member's Team view (`params.user`: the runtime serves it to that member alone). */
export const TEAM_TYPE = key("team");
export const teamView = (user: string) => `team-${encodeURIComponent(user)}`;
