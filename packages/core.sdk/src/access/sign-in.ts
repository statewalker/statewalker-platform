// How a person signs in to a host (statewalker/statewalker-platform#242), on both sides.
//
// A person is a public key (@statewalker/httpeers-person): the key pair stays with them, and a host
// knows the public key only, under the name it was enrolled with. Signing in proves the key:
//
//   1. the host gives a challenge: random, signed by the host, good for a minute and for one use;
//   2. the person signs it together with what they ask, their name and the host they are on
//      (`proofOf`), so a proof made for one host, name or purpose is worth nothing for another;
//   3. the host checks the proof (`provedBy`) and gives a session token.
//
// A name is first given to a person by an invite: a link the host's keeper makes (`inviteLink`),
// for one name, one use and a limited time. The host holds no password and no private key.
//
// What the host signs, challenges, invites and session tokens, is ./tokens. Nothing here needs it.

import {
  fromBase64Url,
  lengthPrefixed,
  type PersonKey,
  toBase64Url,
  verifyingKeyOf,
} from "@statewalker/httpeers-person";
import { KEY_PREFIX } from "./levels.js";

/** A person's name on a host: what their runtimes' addresses start with. */
export const isUserName = (name: unknown): name is string =>
  typeof name === "string" && /^[a-z0-9-]{1,64}$/.test(name);

/** Whether `key` is a public key a person or their device may have. */
export const isPersonKey = async (key: string): Promise<boolean> => !!(await verifyingKeyOf(key));

/** A person as an access list and a path rule name them: by their public key, whatever name they
 * have on the host. No user or team name has a colon. */
export const principalOf = (person: string): string => `${KEY_PREFIX}${person}`;

/** The link that brings an invite to a person. The invite is in the part after `#`, which a
 * browser never sends to a server; the name is there only to be shown. */
export function inviteLink(address: string | URL, name: string, invite: string): string {
  const url = new URL(address);
  url.hash = `invite=${name}.${encodeURIComponent(invite)}`;
  return url.href;
}

/** The invite in a link (`inviteLink`), or in its part after `#`; undefined when it has none. */
export function inviteIn(text: string): { name: string; invite: string } | undefined {
  const found = /#invite=([a-z0-9-]{1,64})\.([\w%=-]+)$/.exec(text.trim());
  if (!found) return undefined;
  try {
    return { name: found[1] as string, invite: decodeURIComponent(found[2] as string) };
  } catch {
    return undefined; // cut in the middle of an escape
  }
}

/** The link that signs another of a person's devices in (`POST /auth/link`). As in an invite's, what
 * opens it is after `#`, which a browser never sends to a server. */
export function deviceLink(address: string | URL, name: string, link: string): string {
  const url = new URL(address);
  url.hash = `device=${name}.${link}`;
  return url.href;
}

/** What a device's link holds (`deviceLink`); undefined when `text` has none. */
export function deviceLinkIn(text: string): { name: string; link: string } | undefined {
  const found = /#device=([a-z0-9-]{1,64})\.([a-z0-9]{64})$/.exec(text.trim());
  return found ? { name: found[1] as string, link: found[2] as string } : undefined;
}

/** What a keeper asks of the people of a host: to see them; to invite a new name, as a keeper or not,
 * or its person who lost their key; to end an invite (its id); to make a keeper of somebody, or no
 * more; to block somebody, or no more; to trust a visitor, whose code then runs. */
export const KEEPER_ASKS = [
  "people",
  "invite-person",
  "invite-keeper",
  "renew-person",
  "end-invite",
  "make-keeper",
  "unmake-keeper",
  "block",
  "unblock",
  "trust",
  "limits",
  "applications",
  "delete-application",
  "delete-person",
  "remove-key",
  "clean-up",
  "clean-nightly",
] as const;
export type KeeperAsk = (typeof KEEPER_ASKS)[number];

/** What the first visitor of a new host proves their key for: to take `name` and keep the host. No
 * invite has a colon. */
export const setupSubject = (name: string): string => `setup:${name}`;

/** What a visitor of an open host proves their key for: to get a name, which the host makes. */
export const ENTER = "enter:";

/** What a device proves its key for: to list what opens `name`, start a link, remove a device,
 * approve the one that opened the link, or add (`passkeyName`, ./passkey) or remove a passkey; of a
 * keeper, what they ask about `device`: a name, an invite's id, or JSON, which alone may have a colon. */
export const deviceSubject = (
  ask: "list" | "link" | "remove" | "approve" | "add-passkey" | "remove-passkey" | KeeperAsk,
  name: string,
  device = "",
): string => `${ask}:${name}:${device}`;

/** What a person signs: the challenge, for one purpose, one host and one name (or invite). */
export interface ProofSubject {
  purpose: "sign-in" | "enroll" | "device";
  /** The host as the person's browser names it (`location.host`). */
  host: string;
  /** The name they sign in under, the invite they take, or what they ask of their devices
   * (`deviceSubject`). */
  subject: string;
  challenge: string;
}

const signedBytes = ({ purpose, host, subject, challenge }: ProofSubject) =>
  lengthPrefixed([
    "statewalker/sign-in/v1",
    purpose,
    host,
    subject,
    challenge,
  ]) as Uint8Array<ArrayBuffer>;

/** The person's signature on `what` (base64url). */
export async function proofOf(key: PersonKey, what: ProofSubject): Promise<string> {
  return toBase64Url(
    new Uint8Array(await crypto.subtle.sign("Ed25519", key.privateKey, signedBytes(what))),
  );
}

/** Whether `signature` is `person`'s, on `what`. Whether the challenge is the host's and fresh is
 * `readChallenge`'s (./tokens). */
export async function provedBy(
  person: string,
  signature: string,
  what: ProofSubject,
): Promise<boolean> {
  const key = await verifyingKeyOf(person);
  const bytes = fromBase64Url(signature) as Uint8Array<ArrayBuffer> | undefined;
  return !!key && !!bytes && crypto.subtle.verify("Ed25519", key, bytes, signedBytes(what));
}
