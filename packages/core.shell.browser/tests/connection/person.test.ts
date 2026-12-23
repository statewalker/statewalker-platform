import { expect, it } from "vitest";
import {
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
