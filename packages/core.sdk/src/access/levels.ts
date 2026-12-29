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

/** Whether who holds `level` may do what `needs` asks for. */
export const levelCovers = (level: Level, needs: Level): boolean => RANK[level] >= RANK[needs];

/** How a person's key is written as a principal (./sign-in `principalOf`). No name has a colon. */
export const KEY_PREFIX = "key:";

/** The names an access list and a path rule may give a caller access by. Who signed in with a key
 * is that key, and their teams: their user name, which a recovery passes on to another key, gives
 * them nothing. Without a key (a development login, a page's own host), it is their user name. */
export function principalsOf(who: { user: string; teams?: readonly string[] }): string[] {
  const teams = who.teams ?? [];
  return teams.some((t) => t.startsWith(KEY_PREFIX)) ? [...teams] : [who.user, ...teams];
}

/** A principal's level on a runtime, from its owner (a user or a team, by name) and its access list
 * (`principalsOf`, by level or role): the highest that names them. */
export function memberLevel(
  who: { user: string; teams?: readonly string[] },
  owner: string,
  rights: Readonly<Record<string, Level | Role>>,
): Level | undefined {
  if (who.user === owner || who.teams?.includes(owner)) return "admin";
  let best: Level | undefined;
  for (const name of principalsOf(who)) {
    const given = rights[name];
    if (!given) continue;
    const level = levelOf(given);
    if (!best || RANK[level] > RANK[best]) best = level;
  }
  return best;
}
