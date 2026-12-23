// Signing in with a person's key (@statewalker/core.sdk/access/sign-in):
//   POST /auth/challenge  {} -> { challenge }
//   POST /auth/sign-in  { name, person, challenge, signature } -> { name, token }
//   POST /auth/enroll   { invite, person, challenge, signature } -> { name, token }
//        takes the invite's name for `person`, then signs them in
// The profile of a name holds its person's public key, and which challenges and invites were used
// (profile-cell.ts). An unknown name, another key and a bad signature are refused alike, so an
// answer never tells whether a name is taken.

import { AuthError } from "@statewalker/core.sdk/access";
import { isUserName, provedBy } from "@statewalker/core.sdk/access/sign-in";
import {
  issueChallenge,
  issueToken,
  readChallenge,
  readInvite,
} from "@statewalker/core.sdk/access/tokens";
import type { Env } from "../index.js";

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

const REFUSED = "This key does not open that name here";

/** Answers a sign-in route; undefined for any other path under /auth. */
export async function signIn(request: Request, url: URL, env: Env): Promise<Reply | undefined> {
  const route = url.pathname;
  if (!["/auth/challenge", "/auth/sign-in", "/auth/enroll"].includes(route)) return undefined;
  const { AUTH_SECRET_KEY: secret, AUTH_PUBLIC_KEY: publicKey } = env;
  if (!secret) return { error: "This host signs nobody in: it has no signing key", status: 500 };
  const host = addressOf(url, env);
  if (!host)
    return { error: "This host signs nobody in: AUTH_HOST does not name its address", status: 500 };
  if (route === "/auth/challenge") return { value: { challenge: issueChallenge(secret) } };

  const body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined;
  const text = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string) : "");
  const [person, challenge, signature] = [text("person"), text("challenge"), text("signature")];
  if (!person || !challenge || !signature)
    return { error: "sign-in: person, challenge and signature", status: 400 };
  try {
    const proven = async (purpose: "sign-in" | "enroll", subject: string) => {
      const fresh = readChallenge(challenge, publicKey);
      const what = { purpose, host, subject, challenge };
      if (!(await provedBy(person, signature, what))) throw new AuthError(401, REFUSED);
      return fresh;
    };
    if (route === "/auth/enroll") {
      const invite = readInvite(text("invite"), publicKey);
      const { id, expires } = await proven("enroll", text("invite"));
      const profile = env.PROFILE.getByName(invite.name);
      if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
      const taken = await profile.call("enroll", [
        person,
        { id: invite.id, expires: invite.expires, recover: invite.recover },
      ]);
      if (taken === "used") return { error: "This invite has been used", status: 409 };
      if (taken === "taken")
        return { error: `Somebody already uses the name "${invite.name}" here`, status: 409 };
      return { value: { name: invite.name, token: issueToken(secret, invite.name, { person }) } };
    }
    const name = body?.name;
    if (!isUserName(name)) return { error: "sign-in: name", status: 400 };
    const { id, expires } = await proven("sign-in", name);
    const profile = env.PROFILE.getByName(name);
    // the key first: only its own person writes anything in a profile
    if ((await profile.call("person", [])) !== person) throw new AuthError(401, REFUSED);
    if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
    return { value: { name, token: issueToken(secret, name, { person }) } };
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, status: e.status };
    throw e;
  }
}
