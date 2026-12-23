import { expect, it } from "vitest";
import {
  deviceLabel,
  type KeptPerson,
  onSignedOut,
  type PersonStore,
  personAt,
} from "../../src/connection/person.js";

const memory = (): PersonStore & { kept?: KeptPerson } => ({
  async get() {
    return this.kept;
  },
  async put(person) {
    this.kept = person;
  },
  async delete() {
    this.kept = undefined;
  },
});

/** A host that records what it is asked, and answers `reply` to anything but a challenge. */
const hostOf = (reply: () => Response) => {
  const asked: { path: string; body: Record<string, string> }[] = [];
  return {
    asked,
    post: async (path: string, body: object) => {
      if (path === "/auth/challenge") return Response.json({ challenge: "c1" });
      asked.push({ path, body: body as Record<string, string> });
      return reply();
    },
  };
};
const refusal = () =>
  Response.json({ error: { code: "unauthenticated", message: "No" } }, { status: 401 });

it("takes an invite's name with a key made here, and signs in with it later", async () => {
  const store = memory();
  const { post, asked } = hostOf(() => Response.json({ name: "alice", token: "t" }));
  const me = personAt(post, store, () => "app.example");
  await expect(me.signIn()).rejects.toThrow("Nobody is signed in");
  expect(await me.enroll({ name: "alice", invite: "i1" })).toEqual({ name: "alice", token: "t" });
  expect(await me.name()).toBe("alice");
  await me.signIn();
  expect(asked.map((a) => a.path)).toEqual(["/auth/enroll", "/auth/sign-in"]);
  expect(asked.map((a) => a.body.person)).toEqual([store.kept?.key.id, store.kept?.key.id]);
  // the private key stays here, and no script can read it
  await expect(
    crypto.subtle.exportKey("pkcs8", store.kept?.key.privateKey as CryptoKey),
  ).rejects.toThrow();
  expect(JSON.stringify(asked)).not.toContain("privateKey");
});

it("keeps the key when the answer to an invite is lost", async () => {
  const store = memory();
  const { post } = hostOf(() => {
    throw new TypeError("Failed to fetch");
  });
  const me = personAt(post, store, () => "app.example");
  await expect(me.enroll({ name: "alice", invite: "i1" })).rejects.toThrow("Failed to fetch");
  expect(await me.name()).toBe("alice");
});

it("stays who it was when an invite is refused", async () => {
  const store = memory();
  let ok = true;
  const { post } = hostOf(() => (ok ? Response.json({ name: "alice", token: "t" }) : refusal()));
  const me = personAt(post, store, () => "app.example");
  await me.enroll({ name: "alice", invite: "i1" });
  ok = false;
  await expect(me.enroll({ name: "bob", invite: "i2" })).rejects.toMatchObject({ status: 401 });
  expect(await me.name()).toBe("alice");
});

it("signs out by deleting the key", async () => {
  const store = memory();
  const { post } = hostOf(() => Response.json({ name: "alice", token: "t" }));
  const me = personAt(post, store, () => "app.example");
  await me.enroll({ name: "alice", invite: "i1" });
  await me.forget();
  expect(store.kept).toBeUndefined();
  expect(await me.name()).toBeUndefined();
  await expect(me.signIn()).rejects.toThrow("Nobody is signed in");
});

it("links a new device: nothing is kept before both sides agreed", async () => {
  const store = memory();
  const { post, asked } = hostOf(() =>
    Response.json({ ticket: "t1", state: "comparing", name: "alice", token: "t" }),
  );
  const me = personAt(
    post,
    store,
    () => "app.example",
    () => "Chrome on Android",
  );
  const side = await me.openLink({ name: "alice", link: "l1" });
  await me.linkState(side);
  await me.answerLink(side, true);
  expect(await me.name()).toBeUndefined();
  expect(asked[0]?.body).toMatchObject({ name: "alice", link: "l1", label: "Chrome on Android" });
  // this side only says yes: it has no right to the name yet, so it signs nothing
  expect(asked[2]).toEqual({
    path: "/auth/link/answer",
    body: { name: "alice", ticket: "t1", yes: true },
  });
  await me.finishLink(side);
  expect(await me.name()).toBe("alice");
  // the device that made the link signs for which device it says yes
  await me.answerLink({ name: "alice", ticket: "k1" }, true, "device-2");
  expect(asked.at(-1)?.body).toMatchObject({ device: "device-2", challenge: "c1" });
});

it("signs out even when the host cannot be told", async () => {
  const store = memory();
  let away = false;
  const { post } = hostOf(() => {
    if (away) throw new TypeError("Failed to fetch");
    return Response.json({ name: "alice", token: "t" });
  });
  const me = personAt(post, store, () => "app.example");
  await me.enroll({ name: "alice", invite: "i1" });
  away = true;
  await me.forget();
  expect(await me.name()).toBeUndefined();
});

it("calls a device by its browser and system", () => {
  expect(
    deviceLabel(
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
    ),
  ).toBe("Chrome on Android");
  expect(
    deviceLabel(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
    ),
  ).toBe("Safari on Mac");
  expect(deviceLabel("curl")).toBe("");
});

it("tells the other tabs that this browser signed out, once its key is gone", async () => {
  const store = memory();
  const { post } = hostOf(() => Response.json({ name: "alice", token: "t" }));
  const me = personAt(post, store, () => "app.example");
  await me.enroll({ name: "alice", invite: "i1" });
  const kept = await new Promise<unknown>((resolve) => {
    const stop = onSignedOut(() => {
      stop();
      resolve(store.kept);
    });
    void me.forget();
  });
  expect(kept).toBeUndefined();
});
