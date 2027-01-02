// A passkey as an authenticator makes it, and what it signs as the browser gives it.

import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { type Passkey, passkeySite } from "@statewalker/core.sdk/access/passkey";

export interface TestPasskey {
  made: Passkey;
  sign(
    challenge: string,
  ): { id: string } & Record<"clientData" | "authenticatorData" | "signature", string>;
}

const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest();

export function newPasskey(host: string): TestPasskey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const id = randomUUID();
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  return {
    made: { id, publicKey: spki, algorithm: -8 },
    sign(challenge) {
      const client = { type: "webauthn.get", challenge, origin: `https://${host}` };
      const clientData = Buffer.from(JSON.stringify(client));
      const data = Buffer.concat([sha256(passkeySite(host)), Buffer.from([0x05, 0, 0, 0, 0])]);
      const signature = sign(null, Buffer.concat([data, sha256(clientData)]), privateKey);
      const [c, a, s] = [clientData, data, signature].map((b) => b.toString("base64url"));
      return {
        id,
        clientData: c as string,
        authenticatorData: a as string,
        signature: s as string,
      };
    },
  };
}
