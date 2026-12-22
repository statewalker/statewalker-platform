// The levels a principal may hold on a runtime, and the roles an access list names them by.

/** What a principal may do on a runtime, each level including the ones before it. */
export type Level = "read" | "write" | "admin";

/** A role, as the access list names the levels. */
export type Role = "owner" | "editor" | "viewer";

const ROLE_LEVEL: Readonly<Record<Role, Level>> = {
  owner: "admin",
  editor: "write",
  viewer: "read",
};

const LEVEL_ROLE: Readonly<Record<Level, Role>> = {
  admin: "owner",
  write: "editor",
  read: "viewer",
};

/** The level a role (or a level) stands for; throws for anything else. */
export function levelOf(roleOrLevel: Role | Level): Level {
  if (roleOrLevel in ROLE_LEVEL) return ROLE_LEVEL[roleOrLevel as Role];
  if (roleOrLevel in LEVEL_ROLE) return roleOrLevel as Level;
  throw new Error(`Not a role: "${String(roleOrLevel)}" (owner, editor, viewer)`);
}

/** The role a level stands for. */
export const roleOf = (level: Level): Role => LEVEL_ROLE[level];

const RANK: Record<Level, number> = { read: 1, write: 2, admin: 3 };

/** A principal's level on a runtime, from its owner (a user or a team) and its access list (users
 * and teams, by level or role): the highest that names the user or one of their teams. */
export function memberLevel(
  who: { user: string; teams?: readonly string[] },
  owner: string,
  rights: Readonly<Record<string, Level | Role>>,
): Level | undefined {
  const names = [who.user, ...(who.teams ?? [])];
  if (names.includes(owner)) return "admin";
  let best: Level | undefined;
  for (const name of names) {
    const given = rights[name];
    if (!given) continue;
    const level = levelOf(given);
    if (!best || RANK[level] > RANK[best]) best = level;
  }
  return best;
}
