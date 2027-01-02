// Tokens and the authorizer of the platform (the consolidated spec's §12, N1), on
// @statewalker/webrun-biscuit (pure TypeScript: the Worker, a Durable Object and a tab run it).
// Split out of apps/platform-model's src/auth/auth.ts (statewalker-root#759, step S1).
//
// A session token, minted by the gateway with its root key (the Worker's secret bindings
// AUTH_SECRET_KEY / AUTH_PUBLIC_KEY, hex; Q2: the gateway holds the key):
//   user("alice"); session("<id>"); expires(<date>);
//   check if time($t), expires($e), $t < $e;
// Its holder narrows it with more blocks (`attenuate`): an agent's token adds checks such as
//   check if operation("run"), command($c), class($c, "read"), exposed($c, "agent");
// A block's checks have no regular expression (`slows`): such a token is refused.
// A block can add checks but never rights: the authorizer trusts the first block and its own
// facts only, so a `user(…)` or a `right(…)` in a later block counts for nothing.
//
// The authorizer (`authorize`), in the app runtime, gets the facts of one request: the runtime, its
// owner, the operation, the level it needs, the command with its class and exposures, the
// resource, the time, and the runtime's access list as `right(user, runtime, level)`. A user holds
// "admin" on their own runtime, and what the access list gives them on another's. Deny by default.
//
// Every value goes in as a parameter (the `datalog` template), never into the Datalog text.

import {
  Biscuit,
  Datalog,
  datalog,
  thirdPartyBlock,
  type VerifiedBiscuit,
} from "@statewalker/webrun-biscuit";
import { AuthError } from "./errors.js";
import { type Level, levelOf, principalsOf, type Role } from "./levels.js";
import { type Files, heldAgent, MAX_WITHIN, MAX_WITHIN_LETTERS } from "./scope.js";
import { isUserName, principalOf } from "./sign-in.js";

export const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

const unhex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** How long a session token holds, in milliseconds: its holder asks for another before that. */
export const SESSION_TTL = 3_600_000;

/** A session token for `user`, signed with the root key; `ttl` in milliseconds. `teams`: the
 * teams the issuer knows the user is a member of (the identity layer's, HTTPeers teams): a team
 * holds a place in an access list like a user, and its membership is never copied into a runtime.
 * `person`: the public key the user proved. It stands beside the teams, as one more principal the
 * user is (`principalOf`), so what an access list or a path rule gives to a key reaches them
 * wherever a team's would. `also`: names that are this same user's (visitors who signed in as them),
 * with the key each proved: what is theirs is the user's, their profiles too. */
export function issueToken(
  secretKey: string,
  user: string,
  {
    ttl = SESSION_TTL,
    now = Date.now(),
    teams = [],
    person,
    also = [],
  }: {
    ttl?: number;
    now?: number;
    teams?: readonly string[];
    person?: string;
    also?: readonly { name: string; key?: string }[];
  } = {},
): string {
  const code = datalog`user(${user});`.add`session(${crypto.randomUUID()});`
    .add`expires(${new Date(now + ttl)});`;
  for (const team of person ? [...teams, principalOf(person)] : teams) code.add`team(${team});`;
  for (const { name, key } of also) {
    code.add`team(${name}); also(${name});`;
    if (key) code.add`team(${principalOf(key)});`;
  }
  code.raw("check if time($t), expires($e), $t < $e;");
  return Biscuit.build(unhex(secretKey), code.source, { params: code.params }).toBase64();
}

/** The holder's narrowing: `code` is checks they write themselves, any value in `params`
 * (`datalog`'s `source` and `params`), never spliced in. */
export const attenuate = (token: string, code: string, params?: Datalog["params"]): string =>
  Biscuit.fromBase64(token)
    .attenuate(code, params ? { params } : undefined)
    .toBase64();

/** `token` narrowed for an agent acting for its user (statewalker/statewalker-root#858): one more
 * block with the fact `agent(<name>)`. The agent may run what its user may among the commands
 * exposed to agents (`expose: ["agent"]`, statewalker/statewalker-platform#363: `authorized`
 * refuses the others); path rules for agents (`PathRule.agent`) and the fragments' defaults for agents then hold
 * for it. No later block takes the fact away, so a token narrowed from it stays an agent's. */
export const asAgent = (token: string, name: string): string =>
  attenuate(token, "agent({name});", { name });

/** `token` narrowed for an agent that reaches the chosen `files` alone (./scope), in every command,
 * search, file tool and job it runs, for as long as the token is narrowed on. Narrowed twice, it
 * reaches what both choose. A token so narrowed is an agent's, also before `asAgent` names it. */
export function withinFiles(token: string, files: Files): string {
  const text = JSON.stringify(files);
  if (files.length > MAX_WITHIN || text.length > MAX_WITHIN_LETTERS)
    throw new Error("Too many files and folders to hold an agent to: name the folders they are in");
  return attenuate(token, "only({files});", { files: text });
}

/** `token` narrowed for an agent that reaches outside services by the connections of these `ids` alone,
 * in every command and job it runs. Narrowed twice, it has those of both. Like `withinFiles`, it makes
 * the token an agent's. */
export const withConnections = (token: string, ids: readonly string[]): string =>
  attenuate(token, "outside({ids});", { ids: JSON.stringify(ids) });

/** `token` narrowed for an agent that only reads: a call that needs more is refused, whatever its
 * user may do and whatever is added to the token later, and no file is written with it, by a command,
 * a file tool or a job. Like `withinFiles`, it makes the token an agent's. */
export const onlyReading = (token: string): string =>
  attenuate(token, 'reads(true); check if needs("read");');

/** A key pair only a holder of `token` can make, the same each time for the same `purpose`: a
 * token holds a secret (its proof), so its digest is one too. */
async function keypairOf(token: string, purpose: string) {
  const text = new TextEncoder().encode(JSON.stringify([purpose, token]));
  const secretKey = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
  // the public key of a secret, as webrun-biscuit gives it: that of a block signed with it
  const { publicKey } = thirdPartyBlock(
    { previousSignature: new Uint8Array() },
    secretKey,
    "check if true;",
  );
  return { secretKey, publicKey: publicKey.key };
}

/** `token` narrowed to one runtime: the edge sends a runtime only such a token, so the code that
 * runs there (an installed fragment's) can use the caller's token at no other runtime. The same
 * token and runtime always give the same narrowed token, on every edge: a runtime tells callers
 * and connections apart by their tokens. A token that takes no more blocks (sealed) cannot be
 * narrowed: a 401. */
export async function forRuntime(token: string, runtime: string): Promise<string> {
  const nextKeypair = await keypairOf(token, `runtime ${runtime}`);
  try {
    return Biscuit.fromBase64(token)
      .attenuate("check if runtime({runtime});", { params: { runtime }, nextKeypair })
      .toBase64();
  } catch {
    throw new AuthError(401, "A token that cannot be narrowed to a runtime");
  }
}

/** What revokes a token: its last block's id, and when the token expires (ms since the epoch). */
export interface Revocation {
  id: string;
  expires: number;
}

/** The id that revokes this token and every token narrowed from it: its last block's. */
export function revocationId(token: string, publicKey: string): string {
  const ids = checked(token, publicKey).verified.revocationIds;
  return ids[ids.length - 1] as string;
}

/** `revocationId`, with the time (ms since the epoch) the token expires: its first block's
 * expiry, which no token narrowed from it outlives. Once past it, the id revokes nothing. */
export function revocationOf(token: string, publicKey: string): Revocation {
  const { verified } = checked(token, publicKey);
  const ids = verified.revocationIds;
  const expires = saidIn(verified, "expires")[0]?.[0];
  return { id: ids[ids.length - 1] as string, expires: Number(expires) * 1000 };
}

/** What the host said in a token: the terms of each fact `name` of its first block. Read, not
 * evaluated: anybody may add blocks to a token they hold, and evaluating runs those too. */
const saidIn = (verified: VerifiedBiscuit, name: string, arity = 1): unknown[][] =>
  (verified.token.blocks[0]?.facts ?? [])
    .map((f) => f.predicate)
    .filter((p) => p.name === name && p.terms.length === arity)
    .map((p) => p.terms.map((t) => ("v" in t ? t.v : undefined)));

type Op =
  VerifiedBiscuit["token"]["blocks"][number]["rules"][number]["expressions"][number][number];
/** `.matches()`, by its number in the Biscuit format (`OpBinary.Kind.Regex`). */
const REGEX = 8;
const isRegex = (op: Op): boolean =>
  (op.kind === "binary" && op.op === REGEX) || (op.kind === "closure" && op.ops.some(isRegex));

/** Whether a block somebody added has a regular expression, which can run for minutes on a few
 * letters and which no time limit interrupts. */
const slows = (verified: VerifiedBiscuit) =>
  verified.token.blocks
    .slice(1)
    .some((b) =>
      [...b.rules, ...b.checks.flatMap((c) => c.queries)].some((r) =>
        r.expressions.some((ops) => ops.some(isRegex)),
      ),
    );

/** The agent a token was narrowed for (`asAgent`): the first `agent(<name>)` fact of any block
 * after the first. Read from the blocks themselves, since the authorizer trusts only the first: the
 * mark only ever narrows (rules for agents), so a later block may add it and none removes it. */
function agentOf(verified: VerifiedBiscuit): string | undefined {
  let agent: string | undefined;
  const within: Files[] = [];
  const outside: string[][] = [];
  let reads = false;
  for (const block of verified.token.blocks.slice(1))
    for (const fact of block.facts) {
      const { name, terms } = fact.predicate;
      const term = terms[0];
      const text = term && "v" in term ? term.v : undefined;
      if (name === "agent" && terms.length === 1 && typeof text === "string") agent ??= text;
      // a set that can't be read holds no file: it was written to narrow
      // (whatever it says: it was written to narrow)
      if (name === "reads") reads = true;
      if (name === "only") within.push(terms.length === 1 ? namesIn(text) : []);
      if (name === "outside") outside.push(terms.length === 1 ? namesIn(text) : []);
    }
  if (!within.length && !outside.length && !reads) return agent;
  return heldAgent({ name: agent ?? "agent", within, outside, ...(reads ? { reads } : {}) });
}

/** What a token's `only(<JSON>)` or `outside(<JSON>)` names. */
function namesIn(text: unknown): string[] {
  try {
    const files: unknown = JSON.parse(String(text));
    return Array.isArray(files) ? files.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/** The tokens whose signature held, by the key that signed them and their text, the latest asked for
 * last. Checking a signature takes milliseconds, and a session brings the same token with every
 * call, to the edge and to its runtime. A signature that held always holds; what can change (the
 * time, what was revoked, the rights) is no part of it. */
const signatures = new Map<string, VerifiedBiscuit>();
const MAX_SIGNATURES = 1000;
/** The longest token kept, in characters: its holder may add blocks to it without end. */
const MAX_KEPT = 4096;

/** The token once its signature holds; throws otherwise. */
function signedBy(publicKey: string, token: string): VerifiedBiscuit {
  const key = `${publicKey} ${token}`;
  const known = signatures.get(key);
  const verified = known ?? Biscuit.fromBase64(token).verify(unhex(publicKey));
  if (token.length > MAX_KEPT) return verified;
  if (known) signatures.delete(key);
  else if (signatures.size >= MAX_SIGNATURES)
    signatures.delete(signatures.keys().next().value as string);
  signatures.set(key, verified);
  return verified;
}

/** What a token says, once its signature holds and it has not expired (`verifyToken`). `verified` is
 * the one remembered for every caller: it never leaves this module, where nothing changes it. */
function checked(
  token: string | undefined,
  publicKey: string,
  now = Date.now(),
): { user: string; teams: string[]; agent?: string; verified: VerifiedBiscuit } {
  if (!token) throw new AuthError(401, "No token");
  let verified: VerifiedBiscuit;
  try {
    verified = signedBy(publicKey, token);
  } catch {
    throw new AuthError(401, "Not a token of this platform");
  }
  const user = saidIn(verified, "user")[0]?.[0];
  const expires = saidIn(verified, "expires")[0]?.[0];
  if (typeof user !== "string") throw new AuthError(401, "A token without a user");
  // a date term: seconds since the epoch
  if (typeof expires !== "bigint") throw new AuthError(401, "A token without an expiry");
  if (Number(expires) * 1000 <= now) throw new AuthError(401, "The token expired");
  if (slows(verified)) throw new AuthError(401, "A token narrowed by a regular expression");
  const teams = saidIn(verified, "team")
    .map(([t]) => t)
    .filter((t): t is string => typeof t === "string");
  const agent = agentOf(verified);
  return { user, teams, ...(agent !== undefined ? { agent } : {}), verified };
}

/** The token's user and teams, once its signature holds and it has not expired; throws a 401
 * otherwise. A team named in a narrowing block counts for nothing. */
export function verifyToken(
  token: string | undefined,
  publicKey: string,
  now = Date.now(),
): {
  user: string;
  teams: string[];
  agent?: string;
  /** Whether it, or a token it was narrowed from, is among the `revoked` ids (`revocationId`). */
  isRevoked(revoked: ReadonlySet<string>): boolean;
} {
  const { verified, ...said } = checked(token, publicKey, now);
  return { ...said, isRevoked: (revoked) => verified.isRevoked(revoked) };
}

/** The token of a request: `Authorization: Bearer …`. Never one in its address: a link would then
 * open what somebody else wrote as a page of the platform's own origin, whose scripts can sign with
 * the key of the person who followed it. */
export const bearer = (request: Request) =>
  /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];

/** The token of a WebSocket's upgrade, for which a browser sets no header: also `?token=`. */
export const socketBearer = (request: Request) =>
  bearer(request) ?? new URL(request.url).searchParams.get("token") ?? undefined;

/** One request, as the authorizer sees it. */
export interface Facts {
  runtime: string;
  owner: string;
  operation: string;
  /** The level the operation needs. */
  needs: Level;
  command?: { id: string; access: Level; expose: readonly string[] };
  resource?: string;
  /** The runtime's access list: principal (`principalsOf`) -> level (or role). */
  rights: Record<string, Level | Role>;
  /** The peer the request came from, as HTTPeers proved it (src/hosts/peers.ts). */
  peer?: string;
  /** Revoked tokens' ids (`revocationId`): such a token, or one narrowed from it, is a 401. */
  revoked?: readonly string[];
}

const POLICY = `
holds($u, "admin") <- user($u), owner($u);
holds($u, "admin") <- user($u), team($t), owner($t);
holds($u, $l) <- user($u), runtime($r), right($u, $r, $l);
holds($u, $l) <- user($u), team($t), runtime($r), right($t, $r, $l);
covers("admin", "admin"); covers("admin", "write"); covers("admin", "read");
covers("write", "write"); covers("write", "read"); covers("read", "read");
allow if holds($u, $l), needs($n), covers($l, $n);
`;

/** May `token` write `owner`'s profile (a user-scope setting)? Only a token of that owner: the
 * caller's own token, carried with the call on the server (`CommandScope.caller`), never the
 * runtime's authority. The fact is `operation("profile-write")`, so a token narrowed to other
 * operations (an agent's, a peer's grant) fails its own checks here. `runtime`: the runtime that
 * writes, which a token narrowed to one runtime (`forRuntime`) must name. Returns the user, or
 * throws a 401 (no token, forged, expired, revoked) or a 403. */
export function authorizeProfileWrite(
  token: string | undefined,
  publicKey: string,
  owner: string,
  {
    revoked,
    runtime,
    now = Date.now(),
  }: { revoked?: readonly string[]; runtime?: string; now?: number } = {},
): string {
  if (!token) throw new AuthError(401, `No caller to write ${owner}'s profile`);
  const { user, verified } = checked(token, publicKey, now);
  if (revoked?.length && verified.isRevoked(new Set(revoked)))
    throw new AuthError(401, "The token was revoked");
  const code = new Datalog().add`operation(${"profile-write"}); profile(${owner});`
    .add`time(${new Date(now)});`.raw(
    "allow if user($u), profile($u); allow if also($u), profile($u);",
  );
  if (runtime !== undefined) code.add`runtime(${runtime});`;
  if (verified.authorize(code.source, { params: code.params }).kind !== "ok")
    throw new AuthError(403, `${user} may not write ${owner}'s profile`, user);
  return user;
}

/** Whose page asks for an invite to this host: the user of a person's own token. One narrowed in
 * any way that names what it is for is refused (403): the token a runtime gets (`forRuntime`), whose
 * code anybody may have written, and an agent's. */
export function authorizeInvite(
  token: string | undefined,
  publicKey: string,
  now = Date.now(),
): string {
  const { user, agent, verified } = checked(token, publicKey, now);
  const code = new Datalog().add`operation(${"invite"}); time(${new Date(now)});`.raw(
    "allow if user($u);",
  );
  if (agent !== undefined || verified.authorize(code.source, { params: code.params }).kind !== "ok")
    throw new AuthError(403, "Only a person's own page invites somebody", user);
  return user;
}

/** Verifies the token, then decides the request; returns the user, or throws a 401 or 403. */
export const authorize = (
  token: string | undefined,
  publicKey: string,
  facts: Facts,
  now = Date.now(),
): string => authorized(token, publicKey, facts, now).user;

/** `authorize`, returning the teams the token names as well (one verification for both). */
export function authorized(
  token: string | undefined,
  publicKey: string,
  facts: Facts,
  now = Date.now(),
): { user: string; teams: string[]; agent?: string } {
  const { user, teams, agent, verified } = checked(token, publicKey, now);
  if (facts.revoked?.length && verified.isRevoked(new Set(facts.revoked)))
    throw new AuthError(401, "The token was revoked");
  const c = facts.command;
  // an agent runs only what is exposed to agents (statewalker/statewalker-platform#363): what its
  // user may run otherwise is a person's, through a page, never a tool's
  if (agent !== undefined && c && facts.operation === "run" && !c.expose.includes("agent"))
    throw new AuthError(
      403,
      `${user}'s agent may not run ${c.id}: it is not exposed to agents`,
      user,
    );
  const code = new Datalog().add`runtime(${facts.runtime}); owner(${facts.owner});`
    .add`operation(${facts.operation}); needs(${facts.needs}); time(${new Date(now)});`;
  if (c) {
    code.add`command(${c.id}); class(${c.id}, ${c.access});`;
    for (const e of c.expose) code.add`exposed(${c.id}, ${e});`;
  }
  if (facts.resource) code.add`resource(${facts.resource});`;
  if (facts.peer) code.add`peer(${facts.peer});`;
  // the rights of others say nothing here, and one a key's holder has by name only gives nothing
  const principals = principalsOf({ user, teams });
  for (const [u, l] of Object.entries(facts.rights))
    if (principals.includes(u)) code.add`right(${u}, ${facts.runtime}, ${levelOf(l)});`;
  code.raw(POLICY);
  const result = verified.authorize(code.source, { params: code.params });
  if (result.kind !== "ok") {
    const what = c ? `${facts.operation} ${c.id}` : facts.operation;
    throw new AuthError(403, `${user} may not ${what} on ${facts.runtime}`, user);
  }
  return { user, teams, ...(agent !== undefined ? { agent } : {}) };
}

// What a person signs in with (./sign-in): a challenge and an invite are Biscuits of the gateway's
// key too. None stands for another: a session token has a `user`, an invite an `invite`, a
// challenge a `challenge`, each read from the first block only.

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const signed = (secretKey: string, code: Datalog) =>
  Biscuit.build(unhex(secretKey), code.source, { params: code.params }).toBase64();

/** The longest challenge or invite read, in characters: the host's own are a tenth of it, and each
 * block somebody adds is one more signature to check. */
const MAX_SIGNED = 4096;

/** The terms of the one fact `name` in the first block of `text`, once the host's signature
 * holds; undefined otherwise. */
function factIn(text: string, publicKey: string, name: string, arity: number) {
  if (text.length > MAX_SIGNED) return undefined;
  try {
    return saidIn(Biscuit.fromBase64(text).verify(unhex(publicKey)), name, arity)[0];
  } catch {
    return undefined;
  }
}

/** A fresh challenge of the host. */
export function issueChallenge(secretKey: string, now = Date.now()): string {
  return signed(secretKey, datalog`challenge(${crypto.randomUUID()}, ${new Date(now + MINUTE)});`);
}

export interface Invite {
  id: string;
  /** The name it gives. */
  name: string;
  /** When it ends (ms since the epoch). */
  expires: number;
  /** When it was made, to the second; 0 for one made before invites said so. */
  made: number;
  /** Whether it gives a taken name to a new key: for a person who lost theirs. What others shared
   * with them stays theirs. */
  recover: boolean;
  /** Whether the name goes to somebody else (`recover` is true too): nothing that was shared with
   * the person before them is theirs. */
  reassign: boolean;
  /** The app runtime it was made in, which keeps its record and gives its person a role. */
  runtime?: string;
  /** Whether who takes it keeps the host from then on: invites others, and blocks them. */
  keeper: boolean;
}

/** An invite: whoever opens it first takes `name` on the host whose key signs it. `ttl` in
 * milliseconds, seven days by default. */
export function issueInvite(
  secretKey: string,
  name: string,
  {
    ttl = 7 * DAY,
    recover = false,
    reassign = false,
    runtime,
    keeper = false,
    now = Date.now(),
  }: {
    ttl?: number;
    recover?: boolean;
    reassign?: boolean;
    runtime?: string;
    keeper?: boolean;
    now?: number;
  } = {},
): string {
  if (!isUserName(name))
    throw new Error(`"${name}" is not a name (1 to 64 lowercase letters, digits and hyphens)`);
  const code = datalog`invite(${crypto.randomUUID()}, ${name}, ${new Date(now + ttl)}, ${recover || reassign});`;
  if (reassign) code.add`invite_anew(${true});`;
  if (runtime !== undefined) code.add`invite_to(${runtime});`;
  if (keeper) code.add`invite_keeper(${true});`;
  code.add`invite_made(${new Date(now)});`;
  return signed(secretKey, code);
}

/** What an invite gives; throws a 401 for one this host did not make, or that ended. */
export function readInvite(text: string, publicKey: string, now = Date.now()): Invite {
  const [id, name, ends, recover] = factIn(text, publicKey, "invite", 4) ?? [];
  if (typeof id !== "string" || !isUserName(name) || typeof ends !== "bigint")
    throw new AuthError(401, "Not an invite to this host");
  const expires = Number(ends) * 1000; // a date term: seconds since the epoch
  if (expires <= now) throw new AuthError(401, "The invite has expired");
  const [runtime] = factIn(text, publicKey, "invite_to", 1) ?? [];
  const [made] = factIn(text, publicKey, "invite_made", 1) ?? [];
  return {
    id,
    name,
    expires,
    made: typeof made === "bigint" ? Number(made) * 1000 : 0,
    recover: recover === true,
    reassign: factIn(text, publicKey, "invite_anew", 1)?.[0] === true,
    keeper: factIn(text, publicKey, "invite_keeper", 1)?.[0] === true,
    ...(typeof runtime === "string" ? { runtime } : {}),
  };
}

/** The id and the end of a challenge; throws a 401 for one this host did not make, or that
 * ended. */
export function readChallenge(
  text: string,
  publicKey: string,
  now = Date.now(),
): { id: string; expires: number } {
  const [id, ends] = factIn(text, publicKey, "challenge", 2) ?? [];
  if (typeof id !== "string" || typeof ends !== "bigint")
    throw new AuthError(401, "Not a challenge of this host");
  const expires = Number(ends) * 1000;
  if (expires <= now) throw new AuthError(401, "The challenge has expired");
  return { id, expires };
}
