// The members fragment's public contract: who may use this app runtime, listed, given a role and
// taken off, and the Team view of a member. The list is the runtime's own access list (its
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
  access: "read",
  input: {},
  output: ListSchema,
});

/** Lets someone in with a role, or changes their role. */
export const SetRole = command("set-role", {
  title: "Give a role",
  access: "admin",
  input: { name: Name, role: RoleSchema },
  output: ListSchema,
  errors: { fixed: Fixed, self: Self, unknown: Unknown },
});

/** Takes someone's access back at once, their open pages included. Asks first on the caller's
 * page, unless `confirm` is false. */
export const RemoveMember = command("remove", {
  title: "Remove from the team",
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

/** Opens the caller's Team view. */
export const ShowTeam = command("show", {
  title: "Team",
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** The list changed, or a member's page connected or left: the open Team views reload. */
export const MembersChanged = change<Record<string, never>>("members-changed");

/** A member's Team view (`params.user`: the runtime serves it to that member alone). */
export const TEAM_TYPE = key("team");
export const teamView = (user: string) => `team-${encodeURIComponent(user)}`;
