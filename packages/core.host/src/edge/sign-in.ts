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
// A person's devices, each with a key of its own, and their passkeys are ./devices.
// The profile of a name holds its person's public key, and which challenges and invites were used
// (profile-cell.ts). An unknown name, another key and a bad signature are refused alike, so an
// answer never tells whether a name is taken.

import { AuthError, levelOf, type Role } from "@statewalker/core.sdk/access";
import { isUserName, type ProofSubject, provedBy } from "@statewalker/core.sdk/access/sign-in";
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
import type { EntryReply, Env } from "../index.js";
import { jsonOf, TooLong } from "./body.js";
import { DEVICE_ROUTES, devices } from "./devices.js";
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

/** The longest an owner's invite works, in days, and how long it does unless they say. */
const [MAX_DAYS, DAYS] = [30, 7];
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
  authorizeInvite(token, env.AUTH_PUBLIC_KEY);
  const body = (await jsonOf(request).catch(notLong)) as Record<string, unknown> | undefined;
  const { runtime, name, role, days = DAYS } = body ?? {};
  if (typeof runtime !== "string" || !runtime) return { error: "invite: runtime", status: 400 };
  if (!isUserName(name))
    return { error: "A name has 1 to 64 lowercase letters, digits and hyphens", status: 400 };
  if (!["owner", "editor", "viewer"].includes(String(role)))
    return { error: "invite: role (owner, editor, viewer)", status: 400 };
  if (typeof days !== "number" || !(days > 0 && days <= MAX_DAYS))
    return { error: `invite: days (at most ${MAX_DAYS})`, status: 400 };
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

/** What the runtime of an invite keeps of it; undefined when it has none, or is gone. */
const recordOf = async (env: Env, { id, runtime }: Invite) =>
  runtime === undefined ? undefined : env.RUNTIME.getByName(runtime).call("inviteOf", [id]);

/** The page then makes another key, and asks again. */
const STALE = "This key belongs to somebody already: a new one is needed";
const REFUSED = "This key does not open that name here";

const ROUTES = [
  ...["challenge", "sign-in", "enroll", "invite", "invited", "decline"].map((r) => `/auth/${r}`),
  ...DEVICE_ROUTES,
];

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
  const text = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string) : "");
  try {
    if (route === "/auth/invited") {
      const invite = readInvite(text("invite"), publicKey);
      const kept = await recordOf(env, invite);
      if (!invite.runtime) return { value: { name: invite.name, state: "waiting" } };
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
  try {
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
    if (route === "/auth/enroll") {
      const invite = readInvite(text("invite"), publicKey);
      const { id, expires } = await proven("enroll", text("invite"));
      if (invite.runtime !== undefined) {
        const state = (await recordOf(env, invite))?.state;
        if (state !== "waiting" && state !== "accepted") return { error: ENDED, status: 410 };
      }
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
      const { runtime } = invite;
      // after the name is theirs: asked again (an answer was lost), the same person gets here
      if (runtime !== undefined)
        await env.RUNTIME.getByName(runtime).call("answerInvite", [invite.id, "accepted"]);
      // the person, not the device: what is shared with them names the first key of the name
      const who = await profile.call("personOf", [person]);
      if (!who || !(await isKeyOf(env, who, invite.name))) throw new AuthError(401, REFUSED);
      const token = issueToken(secret, invite.name, { person: who });
      return { value: { name: invite.name, token, ...(runtime !== undefined ? { runtime } : {}) } };
    }
    const name = body?.name;
    if (!isUserName(name)) return { error: "sign-in: name", status: 400 };
    const { id, expires } = await proven("sign-in", name);
    const profile = env.PROFILE.getByName(name);
    // the key first: only its own person writes anything in a profile
    if (!(await profile.call("personOf", [person]))) throw new AuthError(401, REFUSED);
    if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
    const who = await profile.call("personOf", [person, { label: text("label") }]);
    if (!who) throw new AuthError(401, REFUSED); // removed meanwhile
    // another name's person: what was shared with them is not this one's
    if (!(await isKeyOf(env, who, name))) throw new AuthError(401, REFUSED);
    return { value: { name, token: issueToken(secret, name, { person: who }) } };
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
}
