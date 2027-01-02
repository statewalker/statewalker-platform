// The devices of a person: each browser has a key of its own, and the profile of a name lists those
// that open it (../profile-cell). A key never leaves its browser, so another device is not given the
// key but adds its own, through a link that works once, for ten minutes:
//
//   1. a device that opens the name asks for a link, and shows it          POST /auth/link
//   2. the new device opens it, with the key it made                       POST /auth/link/open
//   3. both show the same six digits, and their person says yes on both    POST /auth/link/state
//      (the first device's yes is its signature on the new key)            POST /auth/link/answer
//   4. the new device signs in with its key                                POST /auth/sign-in
//
// The person compares the digits to know that the device they are adding is the one they hold: the
// link may have been opened by somebody else first. The host, which issues every token, makes them.
//
//   POST /auth/devices         { name, <proof> } -> { devices, passkeys }
//   POST /auth/devices/remove  { name, device, <proof> } -> { devices, passkeys }
//
// A passkey (@statewalker/core.sdk/access/passkey) lets a new browser in without another device: it
// signs for the key that browser made, which then signs in as any device does.
//
//   POST /auth/passkeys/add     { name, id, publicKey, algorithm, label, <proof> } -> { devices, passkeys }
//   POST /auth/passkeys/remove  { name, passkey, <proof> } -> { devices, passkeys }
//   POST /auth/passkeys/open    { name, id, device, label, challenge,
//                                 clientData, authenticatorData, signature } -> { name }
//
// <proof>: person (the asking device's key), challenge and signature, for `deviceSubject`. Each side
// of a link then names itself by the ticket it was given.

import { AuthError } from "@statewalker/core.sdk/access";
import {
  passkeyChallenge,
  passkeyKey,
  passkeyName,
  passkeyProved,
} from "@statewalker/core.sdk/access/passkey";
import {
  deviceSubject,
  isPersonKey,
  isUserName,
  type ProofSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { type Device, type Env, type LinkState, PEOPLE } from "../index.js";

export const DEVICE_ROUTES = [
  "/auth/devices",
  "/auth/devices/remove",
  "/auth/link",
  "/auth/link/open",
  "/auth/link/state",
  "/auth/link/answer",
  "/auth/passkeys/add",
  "/auth/passkeys/remove",
  "/auth/passkeys/open",
];

const REFUSED = "This device does not open that name here";
const NOT_HERE = "This passkey does not open that name here";
const GONE = "This link no longer works. Make a new one.";

type Reply = { value: unknown } | { error: string; status: number };

type Proven = (
  purpose: ProofSubject["purpose"],
  subject: string,
) => Promise<{ id: string; expires: number }>;

/** The refusal of who a keeper blocked. Said only to who proved that the name is theirs. */
export const BLOCKED = "A keeper of this server has blocked you";

/** Checks that the device `key` opens `name`, and signed this very request, once. */
export async function askedBy(
  env: Env,
  proven: Proven,
  key: string,
  name: string,
  what: Parameters<typeof deviceSubject>[0],
  about?: string,
): Promise<void> {
  const profile = env.PROFILE.getByName(name);
  const { id, expires } = await proven("device", deviceSubject(what, name, about));
  if (!(await profile.call("personOf", [key]))) throw new AuthError(401, REFUSED);
  if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
  if ((await env.PROFILE.getByName(PEOPLE).call("hostStanding", [name])) === "blocked")
    throw new AuthError(403, BLOCKED);
}

/** Tells the host's list what opens `name` now (../host-keys). */
export async function tellKeys(env: Env, name: string): Promise<void> {
  const keys = await env.PROFILE.getByName(name).call("hostKeysNow", []);
  await env.PROFILE.getByName(PEOPLE).call("hostKeys", [name, keys]);
}

/** Answers a route of a person's devices; undefined for any other. `key`: the asking device's;
 * `proven` checks its proof, and gives the challenge to use up. `host`: the address a passkey must
 * have signed on; `fresh` reads a challenge of this host. */
export async function devices(
  route: string,
  body: Record<string, unknown>,
  env: Env,
  key: string,
  proven: Proven,
  host: string,
  fresh: (challenge: string) => { id: string; expires: number },
): Promise<Reply | undefined> {
  if (!DEVICE_ROUTES.includes(route)) return undefined;
  const text = (name: string) => (typeof body[name] === "string" ? (body[name] as string) : "");
  const name = body.name;
  if (!isUserName(name)) return { error: "devices: name", status: 400 };
  const profile = env.PROFILE.getByName(name);
  const ask = (what: Parameters<typeof deviceSubject>[0], device?: string) =>
    askedBy(env, proven, key, name, what, device);
  const list = async () => ({
    value: {
      devices: (await profile.call("devices", [])) as Device[],
      passkeys: (await profile.call("passkeys", [])).map(({ id, label, added, used }) => ({
        id,
        label,
        added,
        ...(used ? { used } : {}),
      })),
    },
  });
  const at = (state: unknown): Reply =>
    state ? { value: state as LinkState } : { error: GONE, status: 410 };

  switch (route) {
    case "/auth/devices":
      await ask("list");
      return list();
    case "/auth/devices/remove": {
      const device = text("device");
      await ask("remove", device);
      if ((await profile.call("removeDevice", [device])) === "last")
        return { error: "This is the only device that opens the name", status: 409 };
      await tellKeys(env, name);
      return list();
    }
    case "/auth/passkeys/add": {
      const passkey = {
        id: text("id"),
        publicKey: text("publicKey"),
        algorithm: Number(body.algorithm),
      };
      if (!/^[\w-]{1,1400}$/.test(passkey.id) || !(await passkeyKey(passkey)))
        return { error: "passkeys: id, publicKey and algorithm", status: 400 };
      await ask("add-passkey", await passkeyName(passkey));
      if ((await profile.call("addPasskey", [passkey, text("label")])) === "full")
        return { error: "This name has too many passkeys: remove one first", status: 409 };
      await tellKeys(env, name);
      return list();
    }
    case "/auth/passkeys/remove": {
      const passkey = text("passkey");
      await ask("remove-passkey", passkey);
      await profile.call("removePasskey", [passkey]);
      await tellKeys(env, name);
      return list();
    }
    case "/auth/passkeys/open": {
      const [id, device, challenge] = [text("id"), text("device"), text("challenge")];
      const { id: once, expires } = fresh(challenge);
      if (!(await isPersonKey(device))) return { error: "passkeys: device", status: 400 };
      const passkey = await profile.call("passkey", [id]);
      const proof = {
        clientData: text("clientData"),
        authenticatorData: text("authenticatorData"),
        signature: text("signature"),
      };
      const signed = await passkeyChallenge({ host, device, challenge });
      if (!passkey || !(await passkeyProved(passkey, proof, { host, challenge: signed })))
        throw new AuthError(401, NOT_HERE);
      if (!(await profile.call("spend", [once, expires]))) throw new AuthError(401, NOT_HERE);
      if (!(await profile.call("openWithPasskey", [id, device, text("label")])))
        throw new AuthError(401, NOT_HERE); // removed meanwhile
      return { value: { name } };
    }
    case "/auth/link":
      await ask("link");
      return { value: await profile.call("startLink", [key]) };
    case "/auth/link/open": {
      const device = text("device");
      // its own proof that it holds the key it brings
      await proven("device", deviceSubject("link", name, text("link")));
      if (device !== key) return { error: "link: device", status: 400 };
      const opened = await profile.call("openLink", [text("link"), { key, label: text("label") }]);
      if (opened === "full")
        return { error: "Too many devices open this name: remove one first", status: 409 };
      if (opened === "taken")
        return { error: "Another device opened this link first. Make a new one.", status: 410 };
      return opened === "unknown" ? { error: GONE, status: 410 } : { value: opened };
    }
    case "/auth/link/state":
      return at(await profile.call("linkState", [text("ticket")]));
    default: {
      const yes = body.yes === true;
      const device = text("device");
      // the first device's yes: signed, for the key of the device whose digits it compared
      if (yes && key) await ask("approve", device);
      return at(
        await profile.call("answerLink", [
          text("ticket"),
          yes,
          yes && key ? { by: key, device } : undefined,
        ]),
      );
    }
  }
}
