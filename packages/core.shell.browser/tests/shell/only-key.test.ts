// The page says once that this browser is the only way into the person's name.

import { expect, it, vi } from "vitest";
import { tellOnlyKey } from "../../src/shell/only-key.js";

const here = { key: "k1", label: "", here: true };
const phone = { key: "k2", label: "", seen: 1, here: false };
const passkey = { id: "p1", label: "", added: 1 };
const setUp = (ways = { devices: [here], passkeys: [] as (typeof passkey)[] }, open = false) => {
  const kept = new Map<string, string>();
  const tell = vi.fn();
  const storage = () => ({
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  const who = { name: async () => "bob" as string | undefined, ways: async () => ways };
  return { tell, who, go: () => tellOnlyKey(tell, { open: async () => open, who, storage }) };
};

it("says it once", async () => {
  const { tell, go } = setUp();
  await go();
  await go();
  expect(tell).toHaveBeenCalledTimes(1);
});

it("says nothing with another way in, where nobody signs in, or to nobody", async () => {
  for (const at of [
    setUp({ devices: [here, phone], passkeys: [] }),
    setUp({ devices: [here], passkeys: [passkey] }),
    setUp(undefined, true),
  ]) {
    await at.go();
    expect(at.tell).not.toHaveBeenCalled();
  }
  const nobody = setUp();
  nobody.who.name = async () => undefined;
  await nobody.go();
  expect(nobody.tell).not.toHaveBeenCalled();
});

it("says it later when the host was away", async () => {
  const { tell, who, go } = setUp();
  const { ways } = who;
  who.ways = () => Promise.reject(new TypeError("Failed to fetch"));
  await go();
  expect(tell).not.toHaveBeenCalled();
  who.ways = ways;
  await go();
  expect(tell).toHaveBeenCalledTimes(1);
});
