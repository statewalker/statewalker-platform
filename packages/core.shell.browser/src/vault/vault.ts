// PROTOTYPE: the client half of the vault (the page, or a CLI), WebCrypto only.
// A random AES-GCM data key, wrapped by a PBKDF2 password key; values sealed with the data key.
// Source: system.profile's vault (fragments/system.profile/src/secrets.ts, key-store.ts) after
// sandclaw's SecretVault (ADR 2026-11-19-code-kinds-and-trust). A passkey on this device unlocks
// it too (statewalker-root#831, N8): the data key wrapped by a key derived (HKDF) from the
// passkey's WebAuthn PRF output, kept in this browser, never in the profile; the password stays
// the vault's key everywhere else. Dropped here: Web Locks across tabs.

import {
  fromBase64,
  type Sealed,
  StorageError,
  toBase64,
  type VaultAnswer,
  type VaultHeader,
  type VaultRequest,
} from "@statewalker/core.sdk";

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

/** The data key, or a thrown error for a wrong password. `extractable` only to wrap it again
 * (a passkey added). */
export async function unlockVault(header: VaultHeader, password: string, extractable = false) {
  return crypto.subtle.unwrapKey(
    "raw",
    unb64(header.wrapped),
    await passwordKey(password, unb64(header.salt)),
    { name: "AES-GCM", iv: unb64(header.iv) },
    { name: "AES-GCM" },
    extractable,
    ["encrypt", "decrypt"],
  );
}

/** A passkey's WebAuthn PRF (the `prf` extension): a new credential and its output for `salt`,
 * or an existing one's. `webauthnPrf` is the browser's; tests give another. */
export interface PasskeyPrf {
  create(salt: Uint8Array): Promise<{ id: string; output: Uint8Array }>;
  get(id: string, salt: Uint8Array): Promise<Uint8Array>;
}

/** The data key wrapped by a passkey's PRF, as this browser keeps it: the credential, the PRF's
 * salt, and the wrapping. Useless without that passkey. */
export interface VaultPasskey {
  id: string;
  salt: string;
  iv: string;
  wrapped: string;
}

async function prfKey(output: Uint8Array, salt: Uint8Array) {
  const base = await crypto.subtle.importKey(
    "raw",
    output as Uint8Array<ArrayBuffer>,
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: salt as Uint8Array<ArrayBuffer>,
      info: new TextEncoder().encode("statewalker vault passkey"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

/** A new passkey (`prf.create`) wrapping the vault's data key, which the password unlocks. */
export async function addPasskey(
  header: VaultHeader,
  password: string,
  prf: PasskeyPrf,
): Promise<VaultPasskey> {
  const key = await unlockVault(header, password, true).catch(() => {
    throw new Error("Wrong vault password");
  });
  const salt = random(32);
  const { id, output } = await prf.create(salt);
  const iv = random(12);
  const wrapped = await crypto.subtle.wrapKey("raw", key, await prfKey(output, salt), {
    name: "AES-GCM",
    iv,
  });
  return { id, salt: b64(salt), iv: b64(iv), wrapped: b64(wrapped) };
}

/** The data key, unwrapped by the passkey's PRF (`prf.get`); throws for another passkey. */
export async function unlockWithPasskey(
  _header: VaultHeader,
  passkey: VaultPasskey,
  prf: PasskeyPrf,
): Promise<CryptoKey> {
  const salt = unb64(passkey.salt);
  const output = await prf.get(passkey.id, salt);
  return crypto.subtle.unwrapKey(
    "raw",
    unb64(passkey.wrapped),
    await prfKey(output, salt),
    { name: "AES-GCM", iv: unb64(passkey.iv) },
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Where this browser keeps its passkeys' wrappings, one per vault (by its header). */
export function passkeyStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined,
) {
  const keyOf = (header: VaultHeader) => `statewalker.vault-passkey:${header.wrapped.slice(0, 32)}`;
  return {
    get(header: VaultHeader): VaultPasskey | undefined {
      try {
        const text = storage?.getItem(keyOf(header));
        return text ? (JSON.parse(text) as VaultPasskey) : undefined;
      } catch {
        return undefined;
      }
    },
    put(header: VaultHeader, passkey: VaultPasskey): void {
      try {
        storage?.setItem(keyOf(header), JSON.stringify(passkey));
      } catch {
        // storage refused: the passkey is not remembered here
      }
    },
    forget(header: VaultHeader): void {
      try {
        storage?.removeItem(keyOf(header));
      } catch {
        // nothing to forget
      }
    },
  };
}
export type PasskeyStore = ReturnType<typeof passkeyStore>;

/** The browser's passkeys (WebAuthn with the PRF extension) for this page's site; undefined where
 * the browser has none. */
export function webauthnPrf(): PasskeyPrf | undefined {
  if (typeof navigator === "undefined" || !navigator.credentials || !globalThis.PublicKeyCredential)
    return undefined;
  const rp = location.hostname;
  const results = (c: Credential | null) =>
    (c as PublicKeyCredential | null)?.getClientExtensionResults() as {
      prf?: { enabled?: boolean; results?: { first?: BufferSource } };
    };
  const bytes = (b: BufferSource) =>
    new Uint8Array(
      ArrayBuffer.isView(b) ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b,
    );
  const get = async (id: string, salt: Uint8Array) => {
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: random(32),
        rpId: rp,
        allowCredentials: [{ type: "public-key", id: unb64(id) }],
        userVerification: "required",
        extensions: { prf: { eval: { first: salt as Uint8Array<ArrayBuffer> } } },
      },
    });
    const first = results(got)?.prf?.results?.first;
    if (!first) throw new Error("This passkey cannot unlock the vault (no PRF)");
    return bytes(first);
  };
  return {
    async create(salt) {
      const created = (await navigator.credentials.create({
        publicKey: {
          rp: { name: document.title || rp, id: rp },
          user: { id: random(16), name: "vault", displayName: "Vault" },
          challenge: random(32),
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 },
          ],
          authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
          extensions: { prf: { eval: { first: salt as Uint8Array<ArrayBuffer> } } },
        },
      })) as PublicKeyCredential | null;
      if (!created) throw new Error("No passkey was created");
      const id = b64(created.rawId);
      const prf = results(created)?.prf;
      if (prf?.enabled === false) throw new Error("This passkey cannot unlock the vault (no PRF)");
      // some authenticators give the output only on a get
      const first = prf?.results?.first;
      return { id, output: first ? bytes(first) : await get(id, salt) };
    },
    get,
  };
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

/** How the person unlocks: a password (and whether to remember the vault with a passkey on this
 * device), or the passkey this browser remembers. */
export type VaultUnlock = string | { password: string; remember?: boolean } | { passkey: true };

/** What the person is asked: `create`: no vault yet; `passkey`: this browser remembers a passkey for
 * it; `by`: the title of the fragment whose secret it is; `wrong`: why the last answer opened
 * nothing. */
export interface VaultAsk {
  create: boolean;
  passkey: boolean;
  by?: string;
  wrong?: "password" | "passkey";
}

/** A client's answers to its runtimes' vault requests. The data key stays in memory once
 * unlocked; `ask` is asked when there is none, and a wrong password throws, or is asked again
 * (`again`: a person answers, who may cancel). `lock` forgets the key. */
export function vaultAgent(
  ask: (o: VaultAsk) => Promise<VaultUnlock>,
  { prf, passkeys, again }: { prf?: PasskeyPrf; passkeys?: PasskeyStore; again?: boolean } = {},
) {
  let key: Promise<CryptoKey> | undefined;
  const asPassword = (u: VaultUnlock) =>
    typeof u === "string" ? { password: u, remember: false } : u;
  /** After a password: a passkey on this device, if asked (its failure leaves the vault open). */
  const remember = async (header: VaultHeader, password: string) => {
    if (!prf || !passkeys) return;
    try {
      passkeys.put(header, await addPasskey(header, password, prf));
    } catch {
      // no passkey made: the password still unlocks
    }
  };
  const unlock = async (header: VaultHeader, by?: string): Promise<CryptoKey> => {
    const passkey = prf ? passkeys?.get(header) : undefined;
    let wrong: VaultAsk["wrong"];
    for (;;) {
      const u = asPassword(
        await ask({
          create: false,
          passkey: !!passkey,
          ...(by ? { by } : {}),
          ...(wrong ? { wrong } : {}),
        }),
      );
      const withPasskey = "passkey" in u;
      if (withPasskey && (!passkey || !prf)) throw new Error("No passkey for this vault here");
      try {
        if (withPasskey)
          return await unlockWithPasskey(header, passkey as VaultPasskey, prf as PasskeyPrf);
        const unlocked = await unlockVault(header, u.password);
        if (u.remember) await remember(header, u.password);
        return unlocked;
      } catch {
        if (!again)
          throw new Error(
            withPasskey ? "The passkey did not unlock the vault" : "Wrong vault password",
          );
        wrong = withPasskey ? "passkey" : "password";
      }
    }
  };
  const keyOf = (header: VaultHeader, by?: string) => {
    key ??= unlock(header, by);
    key.catch(() => (key = undefined)); // a wrong password or a cancel: ask again next time
    return key;
  };
  return {
    async answer(request: VaultRequest): Promise<VaultAnswer> {
      if (request.op === "unseal")
        return { value: await unseal(await keyOf(request.header, request.by), request.sealed) };
      const { by } = request;
      if (request.header)
        return { sealed: await seal(await keyOf(request.header, by), request.value) };
      const u = asPassword(await ask({ create: true, passkey: false, ...(by ? { by } : {}) }));
      if ("passkey" in u) throw new Error("A new vault needs a password");
      const created = await createVault(u.password);
      key = Promise.resolve(created.key);
      if (u.remember) await remember(created.header, u.password);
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

/** A password the page asks for: what the vault dialog shows, and how it answers. `passkey`: this
 * browser remembers a passkey for the vault; `canRemember`: it can make one (WebAuthn's PRF). */
export interface VaultPrompt extends VaultAsk {
  canRemember: boolean;
  answer(unlock: VaultUnlock | undefined): void;
}

let prompt: VaultPrompt | undefined;
const listeners = new Set<() => void>();
const show = (next: VaultPrompt | undefined) => {
  prompt = next;
  for (const l of listeners) l();
};

const browserStorage = () => {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
};
const prf = webauthnPrf();

/** The reason of a vault its person did not open: the runtime says it in its own words. */
const VAULT_CLOSED = "vault";

/** The vault this page holds: its key stays in memory once the person gives the password or uses
 * this device's passkey (asked through `vaultPrompts`, which the page's dialog draws); it never
 * reaches the runtime. */
export const pageVault = vaultAgent(
  (asked) =>
    new Promise<VaultUnlock>((resolve, reject) =>
      show({
        ...asked,
        canRemember: !!prf,
        answer(unlock) {
          show(undefined);
          if (unlock) resolve(unlock);
          else reject(new StorageError(VAULT_CLOSED, "The vault stays locked"));
        },
      }),
    ),
  { ...(prf ? { prf } : {}), passkeys: passkeyStore(browserStorage()), again: true },
);

/** The password the page is asking for now, if any, for a dialog to draw. */
export const vaultPrompts = {
  current: (): VaultPrompt | undefined => prompt,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
