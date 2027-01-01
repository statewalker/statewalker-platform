// Passkeys (statewalker/statewalker-platform#1074): one more way to let a new browser open a
// person's name, beside another of their devices. Both sides.
//
// The key a browser made stays what signs it in, day after day. A passkey only vouches for such a
// key, once: the new browser makes one, and the passkey signs (WebAuthn) a digest of that very key,
// the host and a challenge the host made (`passkeyChallenge`). So what a passkey signed for one
// browser lets no other in.
//
// The person's name is the passkey's user handle, so the browser finds it without the name typed.
// The handle is not signed: the host looks the passkey up under that name, and a passkey of somebody
// else is not there.

import { fromBase64Url, lengthPrefixed, toBase64Url } from "@statewalker/httpeers-person";

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string) => new TextEncoder().encode(text) as Bytes;
const sha256 = async (bytes: Bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

/** The signatures a passkey may make, as COSE numbers them, the preferred first. */
export const PASSKEY_ALGORITHMS = [-7, -8, -257] as const;

/** A passkey as the host keeps it. */
export interface Passkey {
  /** The credential's id (base64url). */
  id: string;
  /** Its public key (SPKI, base64url), for the signatures of `algorithm`. */
  publicKey: string;
  algorithm: number;
}

/** What a passkey signed (WebAuthn's assertion), each part in base64url. */
export interface PasskeyProof {
  clientData: string;
  authenticatorData: string;
  signature: string;
}

/** The site a passkey of `host` belongs to: its name, without the port. */
export const passkeySite = (host: string): string => new URL(`http://${host}`).hostname;

/** What a passkey signs to let in the browser whose key is `device`, on `host` (base64url). */
export async function passkeyChallenge(what: {
  host: string;
  device: string;
  challenge: string;
}): Promise<string> {
  const { host, device, challenge } = what;
  return toBase64Url(
    await sha256(lengthPrefixed(["statewalker/passkey/v1", host, device, challenge]) as Bytes),
  );
}

/** Names a passkey in what a device signs to add it (./sign-in `deviceSubject`): another key under
 * the same id is another name. */
export const passkeyName = async ({ id, publicKey, algorithm }: Passkey): Promise<string> =>
  toBase64Url(await sha256(lengthPrefixed([id, publicKey, String(algorithm)]) as Bytes));

/** An ECDSA signature as WebAuthn gives it (DER: two integers), as WebCrypto takes it: each in 32
 * bytes; undefined for anything else. */
function rawEcdsa(der: Bytes): Bytes | undefined {
  const raw = new Uint8Array(64);
  if (der[0] !== 0x30 || der[1] !== der.length - 2) return undefined;
  let at = 2;
  for (const end of [32, 64]) {
    const length = der[at + 1] ?? 0;
    let part = der.subarray(at + 2, at + 2 + length);
    if (der[at] !== 0x02 || !length || part.length !== length) return undefined;
    // a zero before a first byte of 0x80 or more keeps the integer positive
    while (part.length > 32 && part[0] === 0) part = part.subarray(1);
    if (part.length > 32) return undefined;
    raw.set(part, end - part.length);
    at += 2 + length;
  }
  return at === der.length ? raw : undefined;
}

const IMPORT = {
  [-7]: { name: "ECDSA", namedCurve: "P-256" },
  [-8]: { name: "Ed25519" },
  [-257]: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
} as const;

/** The passkey's public key; undefined for one that is none, or of an algorithm not taken here. */
export async function passkeyKey({
  publicKey,
  algorithm,
}: Pick<Passkey, "publicKey" | "algorithm">): Promise<CryptoKey | undefined> {
  const spki = fromBase64Url(publicKey) as Bytes | undefined;
  const how = IMPORT[algorithm as keyof typeof IMPORT];
  if (!spki || !how) return undefined;
  return crypto.subtle.importKey("spki", spki, how, false, ["verify"]).catch(() => undefined);
}

/** The flags of WebAuthn's authenticator data: the person was there, and proved it is them. */
const [PRESENT, VERIFIED] = [0x01, 0x04];

/** Whether `passkey` signed `challenge` (`passkeyChallenge`) on `host`'s own page, for the person it
 * checked. Whether the host's challenge in it is fresh is `readChallenge`'s (./tokens). */
export async function passkeyProved(
  passkey: Passkey,
  proof: PasskeyProof,
  { host, challenge }: { host: string; challenge: string },
): Promise<boolean> {
  const [clientData, data, signature] = [
    fromBase64Url(proof.clientData),
    fromBase64Url(proof.authenticatorData),
    fromBase64Url(proof.signature),
  ] as (Bytes | undefined)[];
  if (!clientData || !data || !signature || data.length < 37) return false;
  let said: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown } | null;
  let origin: URL;
  try {
    said = JSON.parse(new TextDecoder().decode(clientData));
    origin = new URL(String(said?.origin));
  } catch {
    return false;
  }
  const site = passkeySite(host);
  // a page under another name of this site may ask for its passkeys too: only the host's own counts
  const own = new URL(`${origin.protocol}//${host}`).host === origin.host;
  const safe = origin.protocol === "https:" || /^(localhost|.+\.localhost)$/.test(site);
  if (said?.type !== "webauthn.get" || said.challenge !== challenge || said.crossOrigin === true)
    return false;
  if (!own || !safe) return false;
  const flags = data[32] as number;
  if (!(flags & PRESENT) || !(flags & VERIFIED)) return false;
  const about = await sha256(utf8(site));
  if (about.some((b, i) => data[i] !== b)) return false;
  const key = await passkeyKey(passkey);
  const signed = passkey.algorithm === -7 ? rawEcdsa(signature) : signature;
  if (!key || !signed) return false;
  const bytes = new Uint8Array(data.length + 32);
  bytes.set(data);
  bytes.set(await sha256(clientData), data.length);
  const how = passkey.algorithm === -7 ? { name: "ECDSA", hash: "SHA-256" } : key.algorithm;
  return crypto.subtle.verify(how, key, signed, bytes);
}
