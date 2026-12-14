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
// A block can add checks but never rights: the authorizer trusts the first block and its own
// facts only, so a `user(…)` or a `right(…)` in a later block counts for nothing.
//
// The authorizer (`authorize`), in the app runtime, gets the facts of one request: the runtime, its
// owner, the operation, the level it needs, the command with its class and exposures, the
// resource, the time, and the runtime's access list as `right(user, runtime, level)`. A user holds
// "admin" on their own runtime, and what the access list gives them on another's. Deny by default.
//
// Every value goes in as a parameter (the `datalog` template), never into the Datalog text.

import { Biscuit, Datalog, datalog, type VerifiedBiscuit } from "@statewalker/webrun-biscuit";

export type Level = "read" | "write" | "admin";

/** A token that is missing, forged or expired (401), or a request the authorizer refuses (403). */
export class AuthError extends Error {
  readonly status: 401 | 403;
  /** The token's user, when the token held but the request was refused. */
  readonly user?: string;
  constructor(status: 401 | 403, message: string, user?: string) {
    super(message);
    this.status = status;
    this.user = user;
  }
}

export const hex = (bytes: Uint8Array) =>
  [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

const unhex = (text: string) =>
  Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/** A session token for `user`, signed with the root key; `ttl` in milliseconds. */
export function issueToken(
  secretKey: string,
  user: string,
  { ttl = 3_600_000, now = Date.now() }: { ttl?: number; now?: number } = {},
): string {
  const code = datalog`user(${user});`.add`session(${crypto.randomUUID()});`
    .add`expires(${new Date(now + ttl)});`.raw("check if time($t), expires($e), $t < $e;");
  return Biscuit.build(unhex(secretKey), code.source, { params: code.params }).toBase64();
}

/** The holder's narrowing: `code` is checks they write themselves, any value in `params`
 * (`datalog`'s `source` and `params`), never spliced in. */
export const attenuate = (token: string, code: string, params?: Datalog["params"]): string =>
  Biscuit.fromBase64(token)
    .attenuate(code, params ? { params } : undefined)
    .toBase64();

/** The id that revokes this token and every token narrowed from it: its last block's. */
export function revocationId(token: string, publicKey: string): string {
  const ids = verifyToken(token, publicKey).verified.revocationIds;
  return ids[ids.length - 1] as string;
}

const read = (verified: VerifiedBiscuit, rule: string): unknown => {
  const term = verified.evaluate("allow if true;").query(rule)[0]?.terms[0];
  return term && "v" in term ? term.v : undefined;
};

/** The token's user, once its signature holds and it has not expired; throws a 401 otherwise. */
export function verifyToken(
  token: string | undefined,
  publicKey: string,
  now = Date.now(),
): { user: string; verified: VerifiedBiscuit } {
  if (!token) throw new AuthError(401, "No token");
  let verified: VerifiedBiscuit;
  try {
    verified = Biscuit.fromBase64(token).verify(unhex(publicKey));
  } catch {
    throw new AuthError(401, "Not a token of this platform");
  }
  const user = read(verified, "u($u) <- user($u)");
  const expires = read(verified, "e($e) <- expires($e)");
  if (typeof user !== "string") throw new AuthError(401, "A token without a user");
  // a date term: seconds since the epoch
  if (typeof expires !== "bigint") throw new AuthError(401, "A token without an expiry");
  if (Number(expires) * 1000 <= now) throw new AuthError(401, "The token expired");
  return { user, verified };
}

/** The token of a request: `Authorization: Bearer …`, or `?token=` (a WebSocket's URL). */
export const bearer = (request: Request) =>
  /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ??
  new URL(request.url).searchParams.get("token") ??
  undefined;

/** One request, as the authorizer sees it. */
export interface Facts {
  runtime: string;
  owner: string;
  operation: string;
  /** The level the operation needs. */
  needs: Level;
  command?: { id: string; access: Level; expose: readonly string[] };
  resource?: string;
  /** The runtime's access list: user -> level. */
  rights: Record<string, Level>;
  /** The peer the request came from, as HTTPeers proved it (src/hosts/peers.ts). */
  peer?: string;
  /** Revoked tokens' ids (`revocationId`): such a token, or one narrowed from it, is a 401. */
  revoked?: readonly string[];
}

const POLICY = `
holds($u, "admin") <- user($u), owner($u);
holds($u, $l) <- user($u), runtime($r), right($u, $r, $l);
covers("admin", "admin"); covers("admin", "write"); covers("admin", "read");
covers("write", "write"); covers("write", "read"); covers("read", "read");
allow if holds($u, $l), needs($n), covers($l, $n);
`;

/** May `token` write `owner`'s profile (a user-scope setting)? Only a token of that owner: the
 * caller's own token, carried with the call on the server (`CommandScope.caller`), never the
 * runtime's authority. The fact is `operation("profile-write")`, so a token narrowed to other
 * operations (an agent's, a peer's grant) fails its own checks here. Returns the user, or throws
 * a 401 (no token, forged, expired, revoked) or a 403. */
export function authorizeProfileWrite(
  token: string | undefined,
  publicKey: string,
  owner: string,
  { revoked, now = Date.now() }: { revoked?: readonly string[]; now?: number } = {},
): string {
  if (!token) throw new AuthError(401, `No caller to write ${owner}'s profile`);
  const { user, verified } = verifyToken(token, publicKey, now);
  if (revoked?.length && verified.isRevoked(new Set(revoked)))
    throw new AuthError(401, "The token was revoked");
  const code = new Datalog().add`operation(${"profile-write"}); profile(${owner});`
    .add`time(${new Date(now)});`.raw("allow if user($u), profile($u);");
  if (verified.authorize(code.source, { params: code.params }).kind !== "ok")
    throw new AuthError(403, `${user} may not write ${owner}'s profile`, user);
  return user;
}

/** Verifies the token, then decides the request; returns the user, or throws a 401 or 403. */
export function authorize(
  token: string | undefined,
  publicKey: string,
  facts: Facts,
  now = Date.now(),
): string {
  const { user, verified } = verifyToken(token, publicKey, now);
  if (facts.revoked?.length && verified.isRevoked(new Set(facts.revoked)))
    throw new AuthError(401, "The token was revoked");
  const code = new Datalog().add`runtime(${facts.runtime}); owner(${facts.owner});`
    .add`operation(${facts.operation}); needs(${facts.needs}); time(${new Date(now)});`;
  const c = facts.command;
  if (c) {
    code.add`command(${c.id}); class(${c.id}, ${c.access});`;
    for (const e of c.expose) code.add`exposed(${c.id}, ${e});`;
  }
  if (facts.resource) code.add`resource(${facts.resource});`;
  if (facts.peer) code.add`peer(${facts.peer});`;
  for (const [u, l] of Object.entries(facts.rights)) code.add`right(${u}, ${facts.runtime}, ${l});`;
  code.raw(POLICY);
  const result = verified.authorize(code.source, { params: code.params });
  if (result.kind !== "ok") {
    const what = c ? `${facts.operation} ${c.id}` : facts.operation;
    throw new AuthError(403, `${user} may not ${what} on ${facts.runtime}`, user);
  }
  return user;
}
