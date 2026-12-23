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
//   POST /auth/devices         { name, <proof> } -> { devices }
//   POST /auth/devices/remove  { name, device, <proof> } -> { devices }
//
// <proof>: person (the asking device's key), challenge and signature, for `deviceSubject`. Each side
// of a link then names itself by the ticket it was given.

import { AuthError } from "@statewalker/core.sdk/access";
import { deviceSubject, isUserName, type ProofSubject } from "@statewalker/core.sdk/access/sign-in";
import type { Env } from "../index.js";
import type { Device, LinkState } from "../profile-cell.js";

export const DEVICE_ROUTES = [
  "/auth/devices",
  "/auth/devices/remove",
  "/auth/link",
  "/auth/link/open",
  "/auth/link/state",
  "/auth/link/answer",
];

const REFUSED = "This device does not open that name here";
const GONE = "This link no longer works. Make a new one.";

type Reply = { value: unknown } | { error: string; status: number };

/** Answers a route of a person's devices; undefined for any other. `key`: the asking device's;
 * `proven` checks its proof, and gives the challenge to use up. */
export async function devices(
  route: string,
  body: Record<string, unknown>,
  env: Env,
  key: string,
  proven: (
    purpose: ProofSubject["purpose"],
    subject: string,
  ) => Promise<{ id: string; expires: number }>,
): Promise<Reply | undefined> {
  if (!DEVICE_ROUTES.includes(route)) return undefined;
  const text = (name: string) => (typeof body[name] === "string" ? (body[name] as string) : "");
  const name = body.name;
  if (!isUserName(name)) return { error: "devices: name", status: 400 };
  const profile = env.PROFILE.getByName(name);
  /** The asking device opens the name, and signed this very request, once. */
  const ask = async (what: Parameters<typeof deviceSubject>[0], device?: string) => {
    const { id, expires } = await proven("device", deviceSubject(what, name, device));
    if (!(await profile.call("personOf", [key]))) throw new AuthError(401, REFUSED);
    if (!(await profile.call("spend", [id, expires]))) throw new AuthError(401, REFUSED);
  };
  const list = async () => ({
    value: { devices: (await profile.call("devices", [])) as Device[] },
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
      return list();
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
      if (opened === "known")
        return { error: "This browser signs in under that name already", status: 409 };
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
