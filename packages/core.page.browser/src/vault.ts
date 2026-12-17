// PROTOTYPE: the client half of the vault (the page, or a CLI), WebCrypto only.
// A random AES-GCM data key, wrapped by a PBKDF2 password key; values sealed with the data key.
// Source: system.profile's vault (fragments/system.profile/src/secrets.ts, key-store.ts) after
// sandclaw's SecretVault (ADR 2026-11-19-code-kinds-and-trust). Dropped here: passkeys (WebAuthn
// PRF), the remembered device key, Web Locks across tabs — they change how the key is unwrapped,
// not where the ciphertext lives.

import {
  fromBase64,
  type Sealed,
  toBase64,
  type VaultAnswer,
  type VaultHeader,
  type VaultRequest,
} from "@statewalker/core.kernel";

const b64 = (bytes: ArrayBuffer | Uint8Array) => toBase64(new Uint8Array(bytes));
const unb64 = (s: string) => fromBase64(s);
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 200_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/** A new vault: the header to store in the profile, and the unlocked key to keep in memory. */
export async function createVault(password: string) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const salt = random(16);
  const iv = random(12);
  const wrapped = await crypto.subtle.wrapKey("raw", key, await passwordKey(password, salt), {
    name: "AES-GCM",
    iv,
  });
  const header: VaultHeader = { salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped) };
  return { header, key };
}

/** The data key, or a thrown error for a wrong password. */
export async function unlockVault(header: VaultHeader, password: string) {
  return crypto.subtle.unwrapKey(
    "raw",
    unb64(header.wrapped),
    await passwordKey(password, unb64(header.salt)),
    { name: "AES-GCM", iv: unb64(header.iv) },
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(key: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return { iv: b64(iv), data: b64(data) };
}

export async function unseal(key: CryptoKey, sealed: Sealed): Promise<unknown> {
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(sealed.iv) },
    key,
    unb64(sealed.data),
  );
  return JSON.parse(new TextDecoder().decode(data));
}

/** A client's answers to its runtimes' vault requests. The data key stays in memory once
 * unlocked; `password` is asked when there is none (`create`: no vault yet), and a wrong one
 * throws. `lock` forgets the key. */
export function vaultAgent(password: (o: { create: boolean }) => Promise<string>) {
  let key: Promise<CryptoKey> | undefined;
  const keyOf = (header: VaultHeader) => {
    key ??= password({ create: false }).then((p) =>
      unlockVault(header, p).catch(() => {
        throw new Error("Wrong vault password");
      }),
    );
    key.catch(() => (key = undefined)); // a wrong password or a cancel: ask again next time
    return key;
  };
  return {
    async answer(request: VaultRequest): Promise<VaultAnswer> {
      if (request.op === "unseal")
        return { value: await unseal(await keyOf(request.header), request.sealed) };
      if (request.header) return { sealed: await seal(await keyOf(request.header), request.value) };
      const created = await createVault(await password({ create: true }));
      key = Promise.resolve(created.key);
      return { header: created.header, sealed: await seal(created.key, request.value) };
    },
    lock() {
      key = undefined;
    },
    get unlocked() {
      return key !== undefined;
    },
  };
}
export type VaultAgent = ReturnType<typeof vaultAgent>;

export type { Sealed, VaultAnswer, VaultHeader, VaultRequest };

/** A password the page asks for: what the vault dialog shows, and how it answers. */
export interface VaultPrompt {
  create: boolean;
  answer(password: string | undefined): void;
}

let prompt: VaultPrompt | undefined;
const listeners = new Set<() => void>();
const show = (next: VaultPrompt | undefined) => {
  prompt = next;
  for (const l of listeners) l();
};

/** The vault this page holds: its key stays in memory once the person gives the password (asked
 * through `vaultPrompts`, which the page's dialog draws); it never reaches the runtime. */
export const pageVault = vaultAgent(
  ({ create }) =>
    new Promise<string>((resolve, reject) =>
      show({
        create,
        answer(password) {
          show(undefined);
          if (password) resolve(password);
          else reject(new Error("The vault stays locked"));
        },
      }),
    ),
);

/** The password the page is asking for now, if any, for a dialog to draw. */
export const vaultPrompts = {
  current: (): VaultPrompt | undefined => prompt,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
