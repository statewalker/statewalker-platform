// A person's devices: each opens the name with a key of its own, is added through a link whose code
// both sides confirm, and can be removed; what is shared with the person follows the person.

import { newCatalog } from "@statewalker/core.sdk";
import {
  deviceLink,
  deviceLinkIn,
  deviceSubject,
  type ProofSubject,
  principalOf,
  proofOf,
} from "@statewalker/core.sdk/access/sign-in";
import { issueInvite, verifyToken } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { localHost } from "../src/index.js";

const app = { id: "test.app", version: "1.0.0", title: "Test", fragments: [] };
let host: ReturnType<typeof localHost>;
let laptop: PersonKey;
let phone: PersonKey;

const post = async (path: string, body: object, token?: string) => {
  const res = await host.fetch(
    new Request(`http://app.example${path}`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body),
    }),
  );
  // biome-ignore lint/suspicious/noExplicitAny: a JSON reply
  return { status: res.status, body: (await res.json()) as any };
};
const proof = async (key: PersonKey, purpose: ProofSubject["purpose"], subject: string) => {
  const { challenge } = (await post("/auth/challenge", {})).body;
  const asked = { purpose, host: "app.example", subject, challenge };
  return { person: key.id, challenge, signature: await proofOf(key, asked) };
};
const enroll = async (key: PersonKey, name: string, options = {}) => {
  const invite = issueInvite(host.env.AUTH_SECRET_KEY as string, name, options);
  return post("/auth/enroll", {
    invite,
    label: "Laptop",
    ...(await proof(key, "enroll", invite)),
  });
};
const signIn = async (key: PersonKey, name = "ann") =>
  post("/auth/sign-in", { name, ...(await proof(key, "sign-in", name)) });
type Ask = Parameters<typeof deviceSubject>[0];
const ask = async (key: PersonKey, what: Ask, path: string, more: object = {}, device = "") =>
  post(path, {
    name: "ann",
    ...more,
    ...(await proof(key, "device", deviceSubject(what, "ann", device))),
  });
const start = async (key = laptop) => ask(key, "link", "/auth/link");
const open = async (key: PersonKey, link: string) =>
  ask(key, "link", "/auth/link/open", { link, device: key.id, label: "Phone" }, link);
const state = (ticket: string) => post("/auth/link/state", { name: "ann", ticket });
const says = (ticket: string, yes: boolean) =>
  post("/auth/link/answer", { name: "ann", ticket, yes });
const approve = (key: PersonKey, ticket: string, device: string) =>
  ask(key, "approve", "/auth/link/answer", { ticket, yes: true, device }, device);
const link = async (key: PersonKey) => {
  const { link, ticket } = (await start()).body;
  const mover = (await open(key, link)).body.ticket;
  await says(mover, true);
  return (await approve(laptop, ticket, key.id)).body;
};
const labels = async (key = laptop) =>
  (await ask(key, "list", "/auth/devices")).body.devices.map((d: { label: string }) => d.label);

beforeEach(async () => {
  host = localHost(newCatalog([app], []), { env: { AUTH_DEV: "0", AUTH_HOST: "app.example" } });
  laptop = await generatePersonKey();
  phone = await generatePersonKey();
  await enroll(laptop, "ann");
});
afterEach(async () => {
  vi.useRealTimers();
  await host.close();
});

it("adds a device once both sides said yes to the same code; it is the same person", async () => {
  const started = await start();
  const { link, ticket } = started.body;
  // the address the first device shows holds all of it
  const shown = new URL(deviceLink("http://app.example/", "ann", link));
  expect(deviceLinkIn(shown.hash)).toEqual({ name: "ann", link });
  expect((await state(ticket)).body).toEqual({ state: "waiting" });
  const mover = (await open(phone, link)).body.ticket;
  const [here, there] = [(await state(ticket)).body, (await state(mover)).body];
  expect(here).toMatchObject({ state: "comparing", device: { key: phone.id, label: "Phone" } });
  expect(here.code).toMatch(/^\d{3} \d{3}$/);
  expect(there.code).toBe(here.code);
  // one yes adds nothing
  expect((await says(mover, true)).body).toMatchObject({ state: "comparing", confirmed: true });
  expect((await signIn(phone)).status).toBe(401);
  expect((await approve(laptop, ticket, phone.id)).body).toEqual({ state: "linked" });
  expect((await state(mover)).body).toEqual({ state: "linked" });

  const signed = await signIn(phone);
  expect(signed.status).toBe(200);
  // access lists name the person, whichever device they use
  const teams = (token: string) => verifyToken(token, host.env.AUTH_PUBLIC_KEY).teams;
  expect(teams(signed.body.token)).toEqual([principalOf(laptop.id)]);
  expect(await labels(phone)).toEqual(["Laptop", "Phone"]);
  // the link is used up
  expect((await open(await generatePersonKey(), link)).status).toBe(410);
});

it("adds nothing when either side says no, or the link runs out", async () => {
  for (const side of ["keeper", "mover"] as const) {
    const { link, ticket } = (await start()).body;
    const mover = (await open(phone, link)).body.ticket;
    await says(side === "keeper" ? ticket : mover, false);
    expect((await state(ticket)).body).toEqual({ state: "declined" });
    expect((await says(mover, true)).body).toEqual({ state: "declined" });
    expect((await approve(laptop, ticket, phone.id)).body).toEqual({ state: "declined" });
  }
  const { link, ticket } = (await start()).body;
  const mover = (await open(phone, link)).body.ticket;
  await says(mover, true);
  vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ["Date"] });
  expect((await approve(laptop, ticket, phone.id)).body).toEqual({ state: "expired" });
  expect((await open(phone, link)).status).toBe(410);
  expect(await labels()).toEqual(["Laptop"]);
});

it("ends a link that two devices open: one of them is a stranger's", async () => {
  const { link, ticket } = (await start()).body;
  const stranger = (await open(await generatePersonKey(), link)).body.ticket;
  expect((await open(phone, link)).status).toBe(410);
  expect((await state(ticket)).body).toEqual({ state: "taken" });
  expect((await says(stranger, true)).body).toEqual({ state: "taken" });
});

it("takes the first device's yes only as its signature on the device compared", async () => {
  const { link, ticket } = (await start()).body;
  const mover = (await open(phone, link)).body.ticket;
  await says(mover, true);
  expect((await says(ticket, true)).body).toMatchObject({ state: "comparing", confirmed: false });
  const other = await generatePersonKey();
  expect((await approve(laptop, ticket, other.id)).body).toMatchObject({ confirmed: false });
  expect((await approve(phone, ticket, phone.id)).status).toBe(401); // not a device yet
  expect((await signIn(phone)).status).toBe(401);
});

it("a stranger lists, links and removes nothing; a proof is for one request", async () => {
  expect((await start(phone)).status).toBe(401);
  expect((await ask(phone, "list", "/auth/devices")).status).toBe(401);
  await link(phone);
  const body = { name: "ann", ...(await proof(laptop, "device", deviceSubject("list", "ann"))) };
  expect((await post("/auth/devices/remove", { ...body, device: phone.id })).status).toBe(401);
  expect((await post("/auth/devices", body)).status).toBe(200);
  expect((await post("/auth/devices", body)).status).toBe(401);
  expect((await state("nobody's")).status).toBe(410);
});

it("a removed device signs in no more, the first one too; the last one stays", async () => {
  await link(phone);
  const remove = (key: PersonKey, device: PersonKey) =>
    ask(key, "remove", "/auth/devices/remove", { device: device.id }, device.id);
  expect((await remove(phone, laptop)).body.devices).toMatchObject([{ label: "Phone" }]);
  expect((await signIn(laptop)).status).toBe(401);
  expect((await remove(phone, phone)).status).toBe(409);
  // still the person whom others shared with
  const { token } = (await signIn(phone)).body;
  expect(verifyToken(token, host.env.AUTH_PUBLIC_KEY).teams).toEqual([principalOf(laptop.id)]);
});

it("a recovery ends every device of the lost person", async () => {
  await link(phone);
  const fresh = await generatePersonKey();
  expect((await enroll(fresh, "ann", { recover: true })).status).toBe(200);
  expect((await signIn(laptop)).status).toBe(401);
  expect((await signIn(phone)).status).toBe(401);
  expect(await labels(fresh)).toEqual(["Laptop"]);
});

it("no runtime's code reaches the devices of a person", async () => {
  const { isEdgeOnly } = await import("@statewalker/core.host");
  for (const m of ["devices", "removeDevice", "startLink", "openLink", "linkState", "answerLink"])
    expect(isEdgeOnly("profile", m), m).toBe(true);
});

it("takes back a browser that opens the name already: nothing is left to compare", async () => {
  await link(phone);
  const { link: again, ticket } = (await start()).body;
  const opened = await open(phone, again);
  expect(opened.status).toBe(200);
  expect((await state(opened.body.ticket)).body).toEqual({ state: "linked" });
  expect((await state(ticket)).body).toEqual({ state: "linked" });
  expect(await labels()).toEqual(["Laptop", "Phone"]);
  expect((await signIn(phone)).status).toBe(200);
});

it("refuses one device too many", async () => {
  let added = 1;
  for (; added < 100; added++) {
    const key = await generatePersonKey();
    const { link, ticket } = (await start()).body;
    const opened = await open(key, link);
    if (opened.status !== 200) {
      expect(opened.status).toBe(409);
      break;
    }
    await says(opened.body.ticket, true);
    await approve(laptop, ticket, key.id);
  }
  expect(added).toBeLessThan(100);
  expect(await labels()).toHaveLength(added);
});
