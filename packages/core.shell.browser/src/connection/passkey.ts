// This browser's passkeys for the page's own address (WebAuthn): making one that opens the person's
// name, and having one vouch for the key of a new browser. What they sign and how the host checks it:
// @statewalker/core.sdk/access/passkey.

import {
  PASSKEY_ALGORITHMS,
  type Passkey,
  type PasskeyProof,
  passkeySite,
} from "@statewalker/core.sdk/access/passkey";
import { isUserName } from "@statewalker/core.sdk/access/sign-in";
import { fromBase64Url, toBase64Url } from "@statewalker/httpeers-person";

export interface Passkeys {
  /** Makes a passkey for `name`, where none of `known` (their ids) is already. */
  create(name: string, known: readonly string[]): Promise<Passkey>;
  /** Has a passkey the person chooses sign `challenge`: whose it is, and what it signed. */
  sign(challenge: string): Promise<{ name: string; id: string } & PasskeyProof>;
}

/** Why no passkey was used: `cancelled` when the person closed the browser's question, or had none;
 * `known` when this device has one of the name already; `other` when it is no passkey of a name (the
 * vault's). */
export class PasskeyError extends Error {
  constructor(readonly reason: "cancelled" | "known" | "other") {
    super(
      {
        cancelled: "No passkey was used",
        known: "This device has a passkey for the name already",
        other: "That passkey does not sign anybody in",
      }[reason],
    );
    this.name = "PasskeyError";
  }
}

const bytes = (text: string) => fromBase64Url(text) as Uint8Array<ArrayBuffer>;
const text = (buffer: ArrayBuffer) => toBase64Url(new Uint8Array(buffer));

const asked = async <T>(question: Promise<Credential | null>): Promise<T> => {
  const given = await question.catch((e) => {
    const { name } = e as Error;
    if (name === "InvalidStateError") throw new PasskeyError("known");
    if (name === "NotAllowedError" || name === "AbortError") throw new PasskeyError("cancelled");
    throw e;
  });
  if (!given) throw new PasskeyError("cancelled");
  return given as T;
};

/** The browser's passkeys; undefined where it has none, or the page's address is a number: a
 * passkey belongs to a name. */
export function browserPasskeys(host = globalThis.location?.host ?? ""): Passkeys | undefined {
  const { credentials } = globalThis.navigator ?? {};
  if (!credentials || !globalThis.PublicKeyCredential || !host) return undefined;
  const site = passkeySite(host);
  if (/^[\d.]+$|^\[/.test(site)) return undefined;
  return {
    async create(name, known) {
      const made = await asked<PublicKeyCredential>(
        credentials.create({
          publicKey: {
            rp: { id: site, name: site },
            user: {
              id: new TextEncoder().encode(name) as Uint8Array<ArrayBuffer>,
              name,
              displayName: name,
            },
            // nothing checks it: the device that adds the passkey vouches for it
            challenge: crypto.getRandomValues(new Uint8Array(32)),
            pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({ type: "public-key", alg })),
            excludeCredentials: known.map((id) => ({ type: "public-key", id: bytes(id) })),
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
          },
        }),
      );
      const reply = made.response as AuthenticatorAttestationResponse;
      const key = reply.getPublicKey();
      if (!key) throw new Error("This passkey's kind of key is not supported");
      return {
        id: text(made.rawId),
        publicKey: text(key),
        algorithm: reply.getPublicKeyAlgorithm(),
      };
    },
    async sign(challenge) {
      const given = await asked<PublicKeyCredential>(
        credentials.get({
          publicKey: { rpId: site, challenge: bytes(challenge), userVerification: "required" },
        }),
      );
      const reply = given.response as AuthenticatorAssertionResponse;
      const name = reply.userHandle && new TextDecoder().decode(reply.userHandle);
      if (!isUserName(name)) throw new PasskeyError("other");
      return {
        name,
        id: text(given.rawId),
        clientData: text(reply.clientDataJSON),
        authenticatorData: text(reply.authenticatorData),
        signature: text(reply.signature),
      };
    },
  };
}
