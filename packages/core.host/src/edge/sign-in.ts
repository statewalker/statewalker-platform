// Signing in with a person's key (@statewalker/core.sdk/access/sign-in):
//   POST /auth/challenge  {} -> { challenge }
//   POST /auth/sign-in  { name, person, challenge, signature } -> { name, token }
//   POST /auth/enroll   { invite, person, challenge, signature } -> { name, token }
//        takes the invite's name for `person`, then signs them in; `runtime` too, for an invite made
//        in one; a 422 when `person` was somebody else's key: the invite waits for a new one
// An owner's page brings people in to their app runtime, where the host's keeper allows it
// (AUTH_INVITES). The link is made here and given to that page alone; the runtime keeps a record
// without it (runtime-cell.ts `recordInvite`), since its code may be anybody's:
//   POST /auth/invite   { runtime, name, role, days? } with the owner's token -> { id, name, expires, invite }
//   POST /auth/invited  { invite } -> { name, runtime?, by?, level?, state }: what a link gives
//   POST /auth/decline  { invite } -> { state }
// A new host (AUTH_SETUP) has nobody who could invite: its first visitor takes a name and keeps it.
//   POST /auth/setup    { name, person, challenge, signature } -> { name, token, keeper }
// An open host (AUTH_OPEN) takes whoever comes, and makes their name: the key's own, when it has one.
//   POST /auth/enter    { person, challenge, signature } -> { name, token, visitor }
// What a keeper asks of the host's people is ./people. Signing in answers with `keeper: true` to one.
// A person's devices, each with a key of its own, and their passkeys are ./devices.
// The profile of a name holds its person's public key, and which challenges and invites were used
// (profile-cell.ts). An unknown name, another key and a bad signature are refused alike, so an
// answer never tells whether a name is taken.

import { AuthError, levelOf, type Role } from "@statewalker/core.sdk/access";
import {
  ENTER,
  isUserName,
  type ProofSubject,
  provedBy,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import {
  authorizeInvite,
  bearer,
  type Invite,
  issueChallenge,
  issueInvite,
  issueToken,
  readChallenge,
  readInvite,
} from "@statewalker/core.sdk/access/tokens";
import {
  type Also,
  type EntryReply,
  type Env,
  MAX_INVITE_DAYS,
  networkOf,
  ownNameOf,
  PEOPLE,
} from "../index.js";
import { jsonOf, TooLong } from "./body.js";
import { BLOCKED, DEVICE_ROUTES, devices, tellKeys } from "./devices.js";
import { PEOPLE_ROUTE, people } from "./people.js";
import { isKeyOf, nameOfKey } from "./person-keys.js";

/** A body that is no JSON is none; one that is too long is refused (`edge`). */
const notLong = (e: unknown) => {
  if (e instanceof TooLong) throw e;
  return undefined;
};

type Reply = { value: unknown } | { error: string; status: number };

/** The host a proof must be made for: the one the settings name. A request's own `Host` is taken
 * only on this machine: anywhere else whoever sends it chooses it, and could pass on a proof that a
 * person made for another host. */
function addressOf(url: URL, env: Env): string | undefined {
  if (env.AUTH_HOST) return env.AUTH_HOST;
  return /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname)
    ? url.host
    : undefined;
}

/** How long an owner's invite works unless they say, in days. */
const DAYS = 7;
const ENDED = "This invite no longer works. Ask for a new one.";

/** Runs a method of an app runtime as the token's user (./edge `enter`). */
type Enter = (
  token: string,
  runtime: string,
  method: string,
  args: unknown[],
) => Promise<EntryReply>;

/** Makes an invite for whom the request names, as its owner. */
async function make(request: Request, env: Env, secret: string, enter: Enter): Promise<Reply> {
  if (env.AUTH_INVITES !== "1")
    return { error: "Only the keeper of this host invites people", status: 403 };
  const token = bearer(request);
  const by = authorizeInvite(token, env.AUTH_PUBLIC_KEY);
  // blocked within the hour their token lasts: they bring nobody in
  if ((await env.PROFILE.getByName(PEOPLE).call("hostStanding", [by])) === "blocked")
    return { error: BLOCKED, status: 403 };
  // who is brought in is trusted
  if (!(await env.PROFILE.getByName(PEOPLE).call("hostTrusts", [by])))
    return { error: "Only people whom a keeper of this server trusts invite others", status: 403 };
  const body = (await jsonOf(request).catch(notLong)) as Record<string, unknown> | undefined;
  const { runtime, name, role, days = DAYS } = body ?? {};
  if (typeof runtime !== "string" || !runtime) return { error: "invite: runtime", status: 400 };
  if (!isUserName(name))
    return { error: "A name has 1 to 64 lowercase letters, digits and hyphens", status: 400 };
  if (!["owner", "editor", "viewer"].includes(String(role)))
    return { error: "invite: role (owner, editor, viewer)", status: 400 };
  if (typeof days !== "number" || !(days > 0 && days <= MAX_INVITE_DAYS))
    return { error: `invite: days (at most ${MAX_INVITE_DAYS})`, status: 400 };
  const invite = issueInvite(secret, name, { ttl: days * 86_400_000, runtime });
  const { id, expires } = readInvite(invite, env.AUTH_PUBLIC_KEY);
  // the runtime first: only its owner learns whether a name is taken
  const allowed = await enter(token as string, runtime, "invites", []);
  if ("status" in allowed) return { error: allowed.error, status: allowed.status };
  const profile = env.PROFILE.getByName(name);
  const taken = await profile.call("devices", []);
  if (taken.length || (await profile.call("passkeys", [])).length)
    return { error: `Somebody already uses the name "${name}" here`, status: 409 };
  const level = levelOf(role as Role);
  const kept = await enter(token as string, runtime, "recordInvite", [
    { id, name, level, expires },
  ]);
  if ("status" in kept) return { error: kept.error, status: kept.status };
  return { value: { id, name, expires, invite } };
}

/** What the runtime of an invite keeps of it; undefined when it has none, or is gone, or when it
 * waits and who made it is blocked, or not trusted: they bring nobody in. */
const recordOf = async (env: Env, { id, runtime }: Invite) => {
  if (runtime === undefined) return undefined;
  const kept = await env.RUNTIME.getByName(runtime).call("inviteOf", [id]);
  if (kept?.state !== "waiting") return kept;
  const hosts = env.PROFILE.getByName(PEOPLE);
  if ((await hosts.call("hostStanding", [kept.by])) === "blocked") return undefined;
  return (await hosts.call("hostTrusts", [kept.by])) ? kept : undefined;
};

/** Whether whoever comes may start here: not before the host has its keeper, whose place they would
 * take. */
export const isOpen = async (env: Env): Promise<boolean> =>
  !!env.AUTH_SECRET_KEY &&
  env.AUTH_OPEN === "1" &&
  !(env.AUTH_SETUP === "1" && (await env.PROFILE.getByName(PEOPLE).call("hostIsEmpty", [])));

/** The profile that answers for every name nobody has: always empty. No person's name has a colon. */
const NOBODY = "host:nobody";

/** `env` where `name`'s profile is `NOBODY`'s: the same answers, and no profile made by asking. */
const without = (env: Env, name: string): Env => ({
  ...env,
  PROFILE: { getByName: (n) => env.PROFILE.getByName(n === name ? NOBODY : n) },
});

/** The browser with the key `person` signed in as `name` now. Was it a visitor's until then, they are
 * that person: what they made and what others shared with them is `name`'s too. Only a visitor whom
 * nothing else opens: somebody with a passkey or a second device stays who they are. Answers with
 * the visitor's name, once. */
async function joined(env: Env, person: string, name: string): Promise<string | undefined> {
  const of = await nameOfKey(env, person);
  if (of === undefined || of === name) return undefined;
  const visitor = env.PROFILE.getByName(of);
  const into = env.PROFILE.getByName(name);
  const [devices, passkeys] = [
    await visitor.call("devices", []),
    await visitor.call("passkeys", []),
  ];
  if (passkeys.length || devices.length !== 1 || devices[0]?.key !== person) return undefined;
  if (!(await into.call("mayAdd", [of]))) return undefined;
  if ((await env.PROFILE.getByName(PEOPLE).call("hostJoin", [person, name])) !== of)
    return undefined;
  return (await into.call("addAlso", [{ name: of, key: person }])) ? of : undefined;
}

/** The page then makes another key, and asks again. */
const STALE = "This key belongs to somebody already: a new one is needed";
const SET_UP = "This server has its keeper already: ask them for an invite";
const REFUSED = "This key does not open that name here";

const ROUTES = [
  ...["challenge", "sign-in", "setup", "enter", "enroll", "invite", "invited", "decline"].map(
    (r) => `/auth/${r}`,
  ),
  PEOPLE_ROUTE,
  ...DEVICE_ROUTES,
];
/** Those that ask about the name in their body. An enrolment never does: its invite says the name. */
const BY_NAME = ["/auth/sign-in", PEOPLE_ROUTE, ...DEVICE_ROUTES];

/** Answers a sign-in route; undefined for any other path under /auth. */
export async function signIn(
  request: Request,
  url: URL,
  env: Env,
  enter: Enter,
): Promise<Reply | undefined> {
  const route = url.pathname;
  if (!ROUTES.includes(route)) return undefined;
  const { AUTH_SECRET_KEY: secret, AUTH_PUBLIC_KEY: publicKey } = env;
  if (!secret) return { error: "This host signs nobody in: it has no signing key", status: 500 };
  const host = addressOf(url, env);
  if (!host)
    return { error: "This host signs nobody in: AUTH_HOST does not name its address", status: 500 };
  if (route === "/auth/challenge") return { value: { challenge: issueChallenge(secret) } };

  try {
    if (route === "/auth/invite") return await make(request, env, secret, enter);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
  const body = (await jsonOf(request).catch(notLong)) as Record<string, unknown> | undefined;
  const hosts = env.PROFILE.getByName(PEOPLE);
  const text = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string) : "");
  try {
    if (route === "/auth/invited") {
      const invite = readInvite(text("invite"), publicKey);
      if (!invite.runtime) {
        if (!(await hosts.call("hostMayJoin", [invite.name, invite.id, invite.made])))
          return { error: ENDED, status: 410 };
        const by = (await hosts.call("hostInviteOf", [invite.id]))?.by;
        return { value: { name: invite.name, ...(by ? { by } : {}), state: "waiting" } };
      }
      const kept = await recordOf(env, invite);
      if (!kept) return { error: ENDED, status: 410 };
      const { name, by, level, state } = kept;
      return { value: { name, runtime: invite.runtime, by, level, state } };
    }
    if (route === "/auth/decline") {
      const { id, runtime } = readInvite(text("invite"), publicKey);
      if (!runtime) return { error: "This invite cannot be declined", status: 400 };
      const state = await env.RUNTIME.getByName(runtime).call("answerInvite", [id, "declined"]);
      return state ? { value: { state } } : { error: ENDED, status: 410 };
    }
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
  const [person, challenge, signature] = [text("person"), text("challenge"), text("signature")];
  const proven = async (purpose: ProofSubject["purpose"], subject: string) => {
    if (!person || !challenge || !signature)
      throw new AuthError(401, "sign-in: person, challenge and signature");
    const fresh = readChallenge(challenge, publicKey);
    const what = { purpose, host, subject, challenge };
    if (!(await provedBy(person, signature, what))) throw new AuthError(401, REFUSED);
    return fresh;
  };
  /** Signs `person` in under `name`, which their key opens: a token, unless a keeper blocked them. */
  const signedIn = async (name: string, more: object = {}): Promise<Reply> => {
    const profile = env.PROFILE.getByName(name);
    // the person, not the device: what is shared with them names the first key of the name
    const who = await profile.call("personOf", [person, { label: text("label") }]);
    if (!who) throw new AuthError(401, REFUSED); // removed meanwhile
    // another name's person: what was shared with them is not this one's
    if (!(await isKeyOf(env, who, name))) throw new AuthError(401, REFUSED);
    const seen = await hosts.call("hostSeen", [name]);
    if (!seen) return { error: BLOCKED, status: 403 };
    // a browser that signs in with another's key for the first time may have been a visitor's
    const added = person === who ? undefined : await joined(env, person, name);
    // the browser brings what it made on its own, before it knew this host
    if (body?.own === true) {
      const own = await ownNameOf(person);
      if (own !== name && (await profile.call("mayAdd", [own])))
        if (await hosts.call("hostAddOwn", [own, name]))
          await profile.call("addAlso", [{ name: own }]);
    }
    await tellKeys(env, name);
    const also: Also[] = await profile.call("also", []);
    const token = issueToken(secret, name, { person: who, also });
    return {
      value: {
        name,
        token,
        ...(seen.keeper ? { keeper: true } : {}),
        ...(seen.visitor ? { visitor: true } : {}),
        ...(also.length ? { also: also.map((a) => a.name) } : {}),
        ...(added ? { added } : {}),
        ...more,
      },
    };
  };
  try {
    // where the list of people is whole, another name is nobody's (../people)
    if (BY_NAME.includes(route) && isUserName(body?.name))
      if ((await hosts.call("hostStanding", [body.name])) === "unknown")
        env = without(env, body.name);
    const kept = await people(route, body ?? {}, env, person, proven);
    if (kept) return kept;
    const answer = await devices(route, body ?? {}, env, person, proven, host, (given) =>
      readChallenge(given, publicKey),
    );
    if (answer) return answer;
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
  if (!person || !challenge || !signature)
    return { error: "sign-in: person, challenge and signature", status: 400 };
  try {
    if (route === "/auth/setup") {
      const name = body?.name;
      if (!isUserName(name))
        return { error: "A name has 1 to 64 lowercase letters, digits and hyphens", status: 400 };
      if (env.AUTH_SETUP !== "1") return { error: SET_UP, status: 409 };
      const { id, expires } = await proven("enroll", setupSubject(name));
      // before any name or key is asked about, which makes its profile
      if (!(await hosts.call("hostMayClaim", [name, person])))
        return { error: SET_UP, status: 409 };
      const of = await nameOfKey(env, person);
      if (of !== undefined && of !== name) return { error: STALE, status: 422 };
      // a name that somebody has: the host had people before its list
      const known = await env.PROFILE.getByName(name).call("person", []);
      if (known !== undefined && known !== person) return { error: SET_UP, status: 409 };
      if (!(await hosts.call("hostClaim", [name, person]))) return { error: SET_UP, status: 409 };
      const profile = env.PROFILE.getByName(name);
      if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
      const given = { id: `setup:${id}`, expires, recover: false };
      const taken = await profile.call("enroll", [person, given, text("label")]);
      if (taken !== "enrolled") return { error: SET_UP, status: 409 };
      return await signedIn(name);
    }
    if (route === "/auth/enter") {
      if (!(await isOpen(env)))
        return { error: "This server lets nobody in without an invite", status: 403 };
      const { id, expires } = await proven("enroll", ENTER);
      // before the key is asked about, which makes its profile
      const network = networkOf(request.headers, env.TRUSTED_PROXIES);
      if (!(await hosts.call("hostMayEnter", [person, network])))
        return {
          error: "Many new people came from your network, or to this server. Try again later",
          status: 429,
        };
      const of = await nameOfKey(env, person);
      const name = of ?? (await hosts.call("hostEnter", [person, await ownNameOf(person)]));
      const profile = env.PROFILE.getByName(name);
      // its visitor is somebody else now, and this browser is not theirs any more
      if (of !== undefined && (await hosts.call("hostStanding", [of])) === "unknown")
        return { error: STALE, status: 422 };
      if (of === undefined) {
        const given = { id: `enter:${id}`, expires, recover: false };
        const taken = await profile.call("enroll", [person, given, text("label")]);
        if (taken !== "enrolled") return { error: STALE, status: 422 };
      } else if (!(await profile.call("personOf", [person]))) return { error: STALE, status: 422 }; // it was removed there
      if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
      return await signedIn(name);
    }
    if (route === "/auth/enroll") {
      const invite = readInvite(text("invite"), publicKey);
      const { id, expires } = await proven("enroll", text("invite"));
      if (invite.runtime !== undefined) {
        const state = (await recordOf(env, invite))?.state;
        if (state !== "waiting" && state !== "accepted") return { error: ENDED, status: 410 };
      }
      if (!(await hosts.call("hostMayJoin", [invite.name, invite.id, invite.made])))
        return { error: ENDED, status: 410 };
      const profile = env.PROFILE.getByName(invite.name);
      if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
      const known = await profile.call("person", []);
      // the person before first: whoever the name goes to now, their key stays theirs
      const before = known === undefined || (await isKeyOf(env, known, invite.name));
      const of = await nameOfKey(env, person);
      const held = {
        // somebody new needs a key that was nobody's, not even this name's
        key: of !== undefined && (of !== invite.name || invite.reassign),
        person: !before,
      };
      const taken = await profile.call("enroll", [
        person,
        {
          id: invite.id,
          expires: invite.expires,
          recover: invite.recover,
          reassign: invite.reassign,
        },
        text("label"),
        held,
      ]);
      if (taken === "used") return { error: "This invite has been used", status: 409 };
      if (taken === "taken")
        return { error: `Somebody already uses the name "${invite.name}" here`, status: 409 };
      if (taken === "stale") return { error: STALE, status: 422 };
      await hosts.call("hostJoined", [
        invite.name,
        {
          id: invite.id,
          expires: invite.expires,
          keeper: invite.keeper,
          anew: invite.reassign,
        },
      ]);
      const { runtime } = invite;
      // after the name is theirs: asked again (an answer was lost), the same person gets here
      if (runtime !== undefined)
        await env.RUNTIME.getByName(runtime).call("answerInvite", [invite.id, "accepted"]);
      return await signedIn(invite.name, runtime !== undefined ? { runtime } : {});
    }
    const name = body?.name;
    if (!isUserName(name)) return { error: "sign-in: name", status: 400 };
    const { id, expires } = await proven("sign-in", name);
    const profile = env.PROFILE.getByName(name);
    // the key first: only its own person writes anything in a profile
    if (!(await profile.call("personOf", [person]))) throw new AuthError(401, REFUSED);
    if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
    return await signedIn(name);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
}
