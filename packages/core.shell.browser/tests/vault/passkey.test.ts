// @vitest-environment node
// A passkey on this device unlocks the vault (statewalker/statewalker-root#831, N8; apps/notes'
// "unlocked with a password or a passkey, its key remembered on the device"): the data key, wrapped
// by a key derived from the passkey's WebAuthn PRF output, is kept in this browser; the password
// stays the vault's own key everywhere else.

import { expect, test } from "vitest";
import {
  addPasskey,
  createVault,
  type PasskeyPrf,
  passkeyStore,
  seal,
  unlockWithPasskey,
  unseal,
  vaultAgent,
} from "../../src/vault/vault.js";

/** A fake authenticator: one credential whose PRF is HMAC-SHA-256 of the salt under its secret. */
function authenticator(secret = "device secret"): PasskeyPrf & { created: number } {
  const prf = async (salt: Uint8Array) => {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return new Uint8Array(await crypto.subtle.sign("HMAC", key, salt as Uint8Array<ArrayBuffer>));
  };
  return {
    created: 0,
    async create(salt) {
      this.created++;
      return { id: "cred-1", output: await prf(salt) };
    },
    async get(_id, salt) {
      return prf(salt);
    },
  };
}

const memory = () => {
  const records = new Map<string, unknown>();
  return passkeyStore({
    getItem: (k) => (records.has(k) ? JSON.stringify(records.get(k)) : null),
    setItem: (k, v) => void records.set(k, JSON.parse(v)),
    removeItem: (k) => void records.delete(k),
  });
};

test("a passkey added with the password unlocks the vault; another device's does not", async () => {
  const { header, key } = await createVault("open sesame");
  const sealed = await seal(key, "s3-key");
  const device = authenticator();
  const passkey = await addPasskey(header, "open sesame", device);
  expect(passkey.id).toBe("cred-1");
  expect(await unseal(await unlockWithPasskey(header, passkey, device), sealed)).toBe("s3-key");
  await expect(unlockWithPasskey(header, passkey, authenticator("elsewhere"))).rejects.toThrow();
  await expect(addPasskey(header, "wrong", device)).rejects.toThrow(/password/i);
});

test("the agent offers the passkey this browser remembers, and remembers one when asked", async () => {
  const device = authenticator();
  const store = memory();
  const offered: boolean[] = [];
  let answer: { password: string; remember?: boolean } | { passkey: true } = {
    password: "pw",
    remember: true,
  };
  const ask = async ({ passkey }: { create: boolean; passkey: boolean }) => {
    offered.push(passkey);
    return answer;
  };
  const agent = vaultAgent(ask, { prf: device, passkeys: store });
  // the first seal creates the vault, and the person asked to remember it with a passkey
  const first = await agent.answer({ op: "seal", value: 42 });
  if (!("sealed" in first) || !first.header) throw new Error("expected a new vault's header");
  expect(device.created).toBe(1);
  expect(store.get(first.header)).toMatchObject({ id: "cred-1" });
  agent.lock();
  // locked again: the passkey is offered, and unlocks without the password
  answer = { passkey: true };
  const back = await agent.answer({ op: "unseal", header: first.header, sealed: first.sealed });
  expect(back).toEqual({ value: 42 });
  expect(offered).toEqual([false, true]);
  // forgotten in this browser: only the password is offered
  store.forget(first.header);
  agent.lock();
  answer = { password: "pw" };
  await agent.answer({ op: "unseal", header: first.header, sealed: first.sealed });
  expect(offered).toEqual([false, true, false]);
});
