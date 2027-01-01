// Path rules and the safety net (statewalker/statewalker-root#740, decided on #722):
//
// - A path rule narrows what a principal may do under a resource URI: `hidden` (not readable, and
//   missing from every listing, search and derived view), `read` (read-only) or `write`. It names
//   whom it applies to: a user or a team (`user`), a role (`role`), or, with neither, everyone.
//   The most specific rule that names the principal wins (the longest pattern; at equal length the
//   most restrictive), and a rule never gives more than the access list does.
// - The rules are compiled once per request into a predicate (`pathAccess`): a listing of a
//   thousand entries costs a JavaScript test per entry, not an authorization per entry
//   (subjects/platform/research/biscuit-resource-and-fragment-access.md §6–§7, measured).
// - `redact` is the safety net the app runtime runs over what leaves it (a command's reply, a view
//   object's frame): every URI the principal may not read is dropped from lists, nulled in fields,
//   and a value that is itself such a URI is gone.

import { type Level, principalsOf, type Role, roleOf } from "./levels.js";
import { holdsAll } from "./masks.js";
import { agentOf, heldTo, pathOf, WITHOUT_COLLECTIONS } from "./scope.js";

/** What a path rule allows under its pattern. */
export type PathMode = "hidden" | "read" | "write";

export interface PathRule {
  /** A resource URI (`resource://notes/private`: it and everything under it), or a glob over
   * URIs (`*` within a segment, `**` across segments: `resource://notes/**\/*.key`). */
  path: string;
  mode: PathMode;
  /** Whom it applies to: a person's key (./sign-in `principalOf`), a team, or a user name. For
   * someone who signed in with a key, a rule with their user name only narrows (`pathAccess`). */
  user?: string;
  /** The role it applies to. */
  role?: Role;
  /** Applies to agents only: a caller whose token was narrowed for an agent (`asAgent`). Such a
   * rule narrows an agent below its user, and the owner's lifts a fragment's default rule for
   * agents (`pathAccess`); it never gives an agent more than its user may do. */
  agent?: true;
}

/** Whom a rule is checked for: the user, the teams their token names, their level here. */
export interface Subject {
  user: string;
  teams?: readonly string[];
  level: Level;
  /** The agent acting for the user, when the token was narrowed for one (`asAgent`). */
  agent?: string;
}

/** What a principal may do at a URI: `hidden`, or a level. */
export type Access = "hidden" | Level;

const RANK: Readonly<Record<Access, number>> = { hidden: 0, read: 1, write: 2, admin: 3 };
const lower = (a: Access, b: Access): Access => (RANK[a] <= RANK[b] ? a : b);

/** A URI, its name kept as it is written: the URL parser drops tabs and line ends wherever they are,
 * and spaces and control characters at the ends. The workspace opens a URI in the same way
 * (`parseUri`). */
const urlOf = (uri: string): URL =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is escaped
  new URL(uri.replace(/[\u0000-\u001f]|^ | (?=$|[#?])/g, encodeURIComponent));

/** A URI's resource, in the one spelling the rules compare: a view URI's resource
 * (`resource+html://notes/a.md?x` → `resource://notes/a.md`), its path read as the workspace
 * reads it (core.sdk's `parseUri`: `.` and `..` resolved, `%xx` decoded, then the files
 * layer's normalisation of that decoded path), without a trailing slash. Any other string is returned as it is. */
export function resourceOf(uri: string): string {
  if (!/^resource(?:\+[\w.-]+)?:\/\//i.test(uri)) return uri;
  try {
    const url = urlOf(uri);
    // then as the files layer reads the decoded path (webrun-files' normalizePath): empty and `.`
    // segments dropped, `..` resolved; a path climbing above the root opens nothing there
    const segments: string[] = [];
    for (const segment of decodeURIComponent(url.pathname).split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") {
        if (!segments.length) return uri;
        segments.pop();
      } else segments.push(segment);
    }
    const path = segments.join("/");
    return `resource://${url.hostname}${path ? `/${path}` : ""}`;
  } catch {
    return uri; // not a URI the workspace opens either
  }
}

const escapeRegExp = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");

/** Where a pattern matches a URI (a glob: the URI or one of its ancestors; a plain URI: itself
 * and what is under it, boundary-aware: `…/priv` is not `…/private`): the length of the shortest of the URI and its ancestors it
 * matches (the folder the rule names, for that URI), -1 where it does not match. */
function matchedAt(pattern: string): (uri: string) => number {
  const base = resourceOf(pattern);
  if (!base.includes("*"))
    return (uri) =>
      uri === base || uri.startsWith(base.endsWith("/") ? base : `${base}/`) ? base.length : -1;
  const re = new RegExp(
    `^${base
      .split("**")
      .map((part) => part.split("*").map(escapeRegExp).join("[^/]*"))
      .join(".*")}$`,
  );
  return (uri) => {
    const start = uri.indexOf("://") + 3;
    for (let at = uri.indexOf("/", start); ; at = uri.indexOf("/", at + 1)) {
      const end = at < 0 ? uri.length : at;
      if (re.test(uri.slice(0, end))) return end;
      if (at < 0) return -1;
    }
  };
}

interface Compiled {
  length: number;
  mode: PathMode;
  test: (uri: string) => boolean;
  /** Where it matches a URI (`matchedAt`). */
  at: (uri: string) => number;
  /** Its last segment names something (not only `*` or `**`): only such a rule lifts a default. */
  names: boolean;
}

const compiled = (r: PathRule): Compiled => {
  const at = matchedAt(r.path);
  const base = resourceOf(r.path).replace(/\/+$/, "");
  const last = base.slice(base.lastIndexOf("/") + 1);
  return {
    length: base.length,
    mode: r.mode,
    test: (uri) => at(uri) >= 0,
    at,
    names: /[^*]/.test(last),
  };
};

const compile = (rules: readonly PathRule[]): Compiled[] =>
  rules
    .map(compiled)
    // the most specific first; at equal length the most restrictive
    .sort((a, b) => b.length - a.length || RANK[a.mode] - RANK[b.mode]);

/**
 * Whether whoever may read something under `to` may read `from` too, for every subject
 * (statewalker/statewalker-root#859: a build copies a source into an output folder, which its
 * readers then read). Conservative, over the owner's rules and the fragments' defaults alike: no
 * rule that hides names `from` without hiding all of `to`, and no rule that does not hide names `to` or
 * something under it without naming `from` (it could lift a hiding rule there). With the first
 * match per layer, that keeps every subject's access at `to` at most its access at `from`, as far
 * as reading goes. A glob that may match under `to` counts as naming it.
 */
export function covers(
  rules: readonly PathRule[],
  defaults: readonly PathRule[],
  from: string,
  to: string,
): boolean {
  const source = resourceOf(from);
  const target = resourceOf(to).replace(/\/+$/, "");
  for (const rule of [...rules, ...defaults]) {
    const c = compiled(rule);
    const base = resourceOf(rule.path).replace(/\/+$/, "");
    const namesFrom = c.test(source);
    // a hiding rule covers a copy only when it hides the whole folder (a bundle mixes sources)
    if (rule.mode === "hidden" && namesFrom && !c.test(target)) return false;
    if (rule.mode !== "hidden" && mayNameUnder(c, base, target) && !namesFrom) return false;
  }
  return true;
}

/** Whether `rule`, whose path is `base`, may name `target` or something under it. */
const mayNameUnder = (c: { test(uri: string): boolean }, base: string, target: string): boolean => {
  const literal = base.split("*")[0] ?? "";
  return (
    c.test(target) ||
    base.startsWith(`${target}/`) ||
    (base.includes("*") && (literal.startsWith(target) || target.startsWith(literal)))
  );
};

/** Whether a rule hides `uri` from someone who may see `folder`, or something in it: what is shown to
 * whoever sees the folder is then not to come from there. In its own folder, a rule that hides all of
 * the folder does not count. For a folder elsewhere, a rule does not count where one of the owner's
 * hides that folder from the same people, and no closer rule may show some of it again. */
export function hidesWithin(
  rules: readonly PathRule[],
  defaults: readonly PathRule[],
  uri: string,
  folder: string,
): boolean {
  const source = resourceOf(uri);
  const target = resourceOf(folder).replace(/\/+$/, "");
  const hiding = [...rules, ...defaults]
    .map((rule) => ({ rule, ...compiled(rule) }))
    .filter((c) => c.mode === "hidden" && c.test(source));
  if (source === target || source.startsWith(`${target}/`))
    return hiding.some((r) => !r.test(target));
  const owners = rules.map((rule) => ({
    rule,
    base: resourceOf(rule.path).replace(/\/+$/, ""),
    ...compiled(rule),
  }));
  const there = owners.filter((c) => c.mode === "hidden" && c.test(target));
  const shows = owners.filter((c) => c.mode !== "hidden" && mayNameUnder(c, c.base, target));
  /** Whether `o` names whoever `r` does. */
  const names = ({ user, role, agent }: PathRule, r: PathRule) =>
    (user === undefined || user === r.user) &&
    (role === undefined || role === r.role) &&
    (!agent || !!r.agent);
  return hiding.some(
    (r) =>
      !there.some(
        (o) =>
          names(o.rule, r.rule) &&
          // (also one that shows the source as well: it does not lift `r` in every layer of
          // `pathAccess`, a rule by user name or a default)
          !shows.some((c) => c.length > o.length),
      ),
  );
}

/** What a subject may do at most where no rule applies: its user's level, or reading for an agent that
 * only reads (`onlyReading`). The rules for a role are still its user's (`Subject.level`): what is
 * hidden from an editor is hidden from an editor's agent that reads. */
export const reachOf = ({ level, agent }: Subject): Level =>
  agentOf(agent ?? "").reads ? "read" : level;

/**
 * The rules compiled for one subject: what it may do at a URI (a view URI is its resource's).
 *
 * `rules` are the owner's (the runtime's and its projects'); `defaults` are the fragments'
 * (statewalker/statewalker-root#858: the git fragment hides `.git` from agents). Three layers, each
 * only lowering the one before:
 * 1. the user's access: the owner's rules that name them (not those for agents), the most specific
 *    winning, never above their level;
 * 2. for an agent (`subject.agent`), the owner's rules again with those for agents, the most
 *    specific winning, and never above layer 1: an agent never gets more than its user;
 * 3. every default rule that names the subject and matches lowers it further, unless an owner's
 *    rule of the same audience (for agents, or not) names what the default names there, or
 *    something under it: the owner's grant to agents (`resource://p/.git`) lifts a default for
 *    agents; a broader rule (`resource://p`), even one that narrows, does not. A default never
 *    raises anything.
 *
 * Then, for a subject with a key, the owner's rules that still name them by their user name (a
 * project's declaration may) lower the result, and never lift another rule: a name may have passed
 * to another person, a rule that hides something from it must not stop hiding.
 *
 * And an agent held to chosen files (`withinFiles`, ./scope) reaches no other, whatever the rules
 * give: the folders on the way to them it may only list. One that only reads (`onlyReading`) writes
 * nowhere.
 */
export function pathAccess(
  rules: readonly PathRule[],
  subject: Subject,
  defaults: readonly PathRule[] = [],
): (uri: string) => Access {
  const role = roleOf(subject.level);
  const level = reachOf(subject);
  const principals = principalsOf(subject);
  const applies = (r: PathRule) =>
    (r.role === undefined || r.role === role) && (!r.agent || !!subject.agent);
  const names = (r: PathRule) =>
    (r.user === undefined || principals.includes(r.user)) && applies(r);
  const byName = compile(
    principals.includes(subject.user)
      ? []
      : rules.filter((r) => r.user === subject.user && applies(r)),
  );
  const mine = rules.filter(names);
  const user = compile(mine.filter((r) => !r.agent));
  const agent = subject.agent ? compile(mine) : undefined;
  const ownAgent = compile(mine.filter((r) => r.agent));
  const fallback = defaults.filter(names).map((r) => ({ ...compiled(r), agent: !!r.agent }));
  const first = (list: Compiled[], uri: string) => list.find((r) => r.test(uri));
  const held = heldTo(subject.agent);
  return (uri) => {
    const resource = resourceOf(uri);
    const reach = held?.(resource) ?? "all";
    if (reach === "none") return "hidden";
    const u = first(user, resource);
    let access: Access = u ? lower(level, u.mode) : level;
    if (agent) {
      const a = first(agent, resource);
      if (a) access = lower(access, a.mode);
    }
    for (const d of fallback) {
      const at = d.at(resource);
      if (at < 0) continue;
      // lifted only by an owner's rule of the same audience that names what the default names,
      // or something under it (`resource://p/.git` lifts `**/.git` there): a broader rule, even
      // one that narrows (`resource://p` read-only for agents), leaves the default in place
      // (a glob whose last segment is only a wildcard, `resource://p/**`, covers what `resource://p`
      // does and names nothing: it lifts no default either)
      const own = (d.agent ? ownAgent : user).find((r) => r.names && r.at(resource) >= at);
      if (own) continue;
      access = lower(access, d.mode);
    }
    const named = first(byName, resource);
    if (named) access = lower(access, named.mode);
    return reach === "list" ? lower(access, "read") : access;
  };
}

/** Whether `agent` is held to a part of the folder at `uri` only. What runs or shows the whole folder
 * as the runtime's own work (a project's scripts) would then tell it of the rest. */
export function heldToPart(agent: string | undefined, uri: string): boolean {
  const { within } = agent === undefined ? { within: [] } : agentOf(agent);
  const path = pathOf(resourceOf(uri));
  return !within.every((files) => holdsAll(files, path));
}

/** Of `folders` (projects), those of which the caller of `scope` is not an agent held to a part: what
 * a command makes of the whole folder, and tells of it, is for these only. One that lacks the files of
 * `WITHOUT_COLLECTIONS` alone holds the folder; what may write in it for the agent asks `heldToPart`.
 * The files that a build wrote are no command's: who holds an agent leaves them out. */
export function notHeldToPart<T extends { uri: string }>(
  scope: {
    caller?: string;
    runtime: { principal(options: { caller: string }): { agent?: string } };
  },
  folders: readonly T[],
): T[] {
  const { agent } = scope.caller ? scope.runtime.principal({ caller: scope.caller }) : {};
  if (agent === undefined) return [...folders];
  const within = agentOf(agent).within.map((files) =>
    files.filter((file) => file !== WITHOUT_COLLECTIONS),
  );
  return folders.filter(({ uri }) => {
    const path = pathOf(resourceOf(uri));
    return within.every((files) => holdsAll(files, path));
  });
}

/** A mount that shows other folders' files (`MountDeclaration.shows`), at `root`. */
export interface ShownAt {
  root: string;
  folders: readonly string[];
  reads?: readonly string[];
}

/** A path's names as they stand in a URI (`uriPath`, which access/ does not reach). */
const inUri = (path: string) => path.replace(/[%#?]/g, encodeURIComponent);

/** The innermost of `shown` that holds `uri`, and the path in it, as it stands in a URI. */
function shownAt(shown: readonly ShownAt[], uri: string) {
  const resource = resourceOf(uri);
  let best: { at: ShownAt; rest: string; length: number } | undefined;
  for (const at of shown) {
    const root = resourceOf(at.root);
    if (resource !== root && !resource.startsWith(`${root}/`)) continue;
    if (root.length > (best?.length ?? -1))
      best = { at, rest: inUri(resource.slice(root.length)), length: root.length };
  }
  return best;
}

/** The folders shown in a folder shown, at most: a longer chain (or a ring) shows nothing. */
const MAX_SHOWN = 8;

/** `access` over mounts that show other folders too: in one, a subject may only read, at most what
 * they may at the same path in each folder it shows, and nothing while a URI it `reads` is hidden
 * from them. */
export function shownAccess(
  access: (uri: string) => Access,
  shown: readonly ShownAt[],
): (uri: string) => Access {
  const at = (uri: string, depth: number): Access => {
    const its = shownAt(shown, uri);
    if (!its) return access(uri);
    if (depth >= MAX_SHOWN) return "hidden";
    const { folders, reads = [] } = its.at;
    if (reads.some((r) => at(r, depth + 1) === "hidden")) return "hidden";
    return folders.reduce<Access>(
      (least, folder) => lower(least, at(`${folder}${its.rest}`, depth + 1)),
      lower(access(uri), folders.length ? "read" : "hidden"),
    );
  };
  return (uri) => at(uri, 0);
}

/** What `uri` in a mount that shows other folders is read from: the same path in each of them, and
 * what the mount `reads`; else `uri` itself. */
export function shownSources(shown: readonly ShownAt[], uri: string, depth = 0): string[] {
  const its = shownAt(shown, uri);
  if (!its || depth >= MAX_SHOWN) return [uri];
  const from = [...its.at.folders.map((f) => `${f}${its.rest}`), ...(its.at.reads ?? [])];
  return [uri, ...from.flatMap((u) => shownSources(shown, u, depth + 1))];
}

/** The URI a string names: the string is one, or an id that ends in one (`editor:resource://…#2`),
 * spaces in its path and all; or it is one token that holds one. A sentence that comes to a URI
 * later names none. Whatever `parseUri` opens is seen here: it takes any case of the scheme, and any
 * character in a path. */
function uriIn(text: string): string | undefined {
  const whole = /^ *[^\s"]*?(resource(?:\+[\w.-]+)?:\/\/[^#?]*)/i.exec(text)?.[1];
  if (whole !== undefined) return whole;
  if (/\s/.test(text)) return undefined;
  return /resource(?:\+[\w.-]+)?:\/\/[^\s#?"]*/i.exec(text)?.[0];
}

/** Every URI a value names (strings that are one token, deep in arrays and objects, keys too). */
export function urisIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    const uri = uriIn(value);
    if (uri !== undefined) out.push(uri);
  } else if (Array.isArray(value)) for (const v of value) urisIn(v, out);
  else if (value && typeof value === "object" && !(value instanceof Uint8Array))
    for (const [k, v] of Object.entries(value)) {
      urisIn(k, out);
      urisIn(v, out);
    }
  return out;
}

const GONE = Symbol("gone");

/** Whether a value names a URI `visible` refuses: itself, or as an object's `uri`, `id` or
 * `surfaceId`. */
function names(value: unknown, visible: (uri: string) => boolean): boolean {
  const refused = (v: unknown) => {
    const uri = typeof v === "string" ? uriIn(v) : undefined;
    return uri !== undefined && !visible(uri);
  };
  if (typeof value === "string") return refused(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    return refused(o.uri) || refused(o.id) || refused(o.surfaceId);
  }
  return false;
}

function walk(value: unknown, visible: (uri: string) => boolean): unknown {
  if (names(value, visible)) return GONE;
  if (Array.isArray(value)) return value.map((v) => walk(v, visible)).filter((v) => v !== GONE);
  if (value && typeof value === "object" && !(value instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const key = uriIn(k);
      if (key !== undefined && !visible(key)) continue;
      const w = walk(v, visible);
      out[k] = w === GONE ? null : w;
    }
    return out;
  }
  return value;
}

/** `value` without what names a URI `visible` refuses: dropped from arrays and from objects'
 * keys, `null` in fields; `undefined` when the value itself names one. Strings with spaces (texts,
 * messages) are not searched. */
export function redact<T>(value: T, visible: (uri: string) => boolean): T | undefined {
  const out = walk(value, visible);
  return out === GONE ? undefined : (out as T);
}
