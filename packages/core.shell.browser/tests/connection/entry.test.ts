// Who a page opens as, from its address, the key kept here and an unfinished device link.

import { deviceLink, deviceLinkIn } from "@statewalker/core.sdk/access/sign-in";
import { expect, it, vi } from "vitest";
import { entryOf } from "../../src/connection/entry.js";

const signedAs = (name: string) => ({ name, token: "t" });
const someone = (name?: string, more: object = {}) => ({
  name: async () => name,
  signIn: vi.fn(async () => signedAs(name as string)),
  enroll: vi.fn(async () => signedAs(name as string)),
  resumeLink: vi.fn(async () => undefined),
  ...more,
});
const refusing = async () => {
  throw Object.assign(new Error("No"), { status: 401 });
};
const LINK = "0a".repeat(32);
const link = deviceLinkIn(new URL(deviceLink("https://app.example/", "ann", LINK)).hash);

it("reads back the link the other device shows", () => {
  expect(link).toEqual({ name: "ann", link: LINK });
});

it("asks about a device link, for a new browser and for another person's", async () => {
  expect(await entryOf(someone(), undefined, link)).toMatchObject({ linking: link });
  const asked = await entryOf(someone("bob"), undefined, link);
  expect(asked).toMatchObject({ linking: link, current: { name: "bob" } });
  expect(asked.signed).toBeUndefined();
  // a key the host took the name from is linked again
  const removed = someone("ann", { signIn: refusing });
  expect(await entryOf(removed, undefined, link)).toMatchObject({ linking: link, refused: "ann" });
});

it("asks nothing when the link is to the name this browser opens", async () => {
  expect(await entryOf(someone("ann"), undefined, link)).toEqual({ signed: signedAs("ann") });
});

it("goes on with an unfinished link, unless the address holds a new one", async () => {
  const pending = { name: "ann", ticket: "t1", key: {}, link: "old" };
  const who = someone("bob", {
    resumeLink: async (asked?: string) => (!asked || asked === "old" ? { pending } : undefined),
  });
  expect(await entryOf(who as never, undefined, undefined)).toMatchObject({
    linking: { name: "ann" },
    pending,
    current: { name: "bob" },
  });
  expect(await entryOf(who as never, undefined, link)).toMatchObject({ pending: undefined });
  const same = { name: "ann", link: "old" };
  expect(await entryOf(who as never, undefined, same)).toMatchObject({ linking: same, pending });
  const done = someone("bob", { resumeLink: async () => ({ signed: signedAs("ann") }) });
  expect(await entryOf(done as never, undefined, undefined)).toEqual({ signed: signedAs("ann") });
});

it("uses up a person's own invite, and fails when the host is away", async () => {
  const who = someone("ann");
  const invited = { name: "ann", invite: "i1" };
  expect(await entryOf(who, invited, undefined)).toEqual({ signed: signedAs("ann") });
  expect(who.enroll).toHaveBeenCalledWith(invited);
  const away = someone("ann", { signIn: () => Promise.reject(new TypeError("Failed to fetch")) });
  await expect(entryOf(away, undefined, undefined)).rejects.toThrow("Failed to fetch");
});
