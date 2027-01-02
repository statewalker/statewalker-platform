import { passkeyChallenge } from "@statewalker/core.sdk/access/passkey";
import { expect, it, vi } from "vitest";
import type { Passkeys } from "../../src/connection/passkey.js";
import {
  deviceLabel,
  type KeptPerson,
  onSignedOut,
  PERSONAL_DATABASE,
  type PendingLink,
  type PersonStore,
  personAt,
} from "../../src/connection/person.js";

const memory = (): PersonStore & { kept?: KeptPerson; link?: PendingLink } => ({
  async get() {
    return this.kept;
  },
  async put(person) {
    this.kept = person;
  },
  async delete() {
    this.kept = undefined;
  },
  async pending() {
    return this.link;
  },
  async setPending(link) {
    this.link = link;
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

it("asks the browser to keep the key it made, for an invite and for a link", async () => {
  const { post } = hostOf(() => Response.json({ name: "alice", token: "t", ticket: "k" }));
  const keep = vi.fn();
  const me = personAt(
    post,
    memory(),
    () => "app.example",
    () => "Here",
    keep,
  );
  await me.enroll({ name: "alice", invite: "i1" });
  expect(keep).toHaveBeenCalledTimes(1);
  await me.finishLink(await me.openLink({ name: "alice", link: "l1" }));
  expect(keep).toHaveBeenCalledTimes(2);
  await me.signIn();
  expect(keep).toHaveBeenCalledTimes(2);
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

/** A host whose link stands at `state`, and that signs `alice` in once it is linked. */
const linking = () => {
  const at = { state: "comparing" };
  const asked: string[] = [];
  const post = async (path: string) => {
    asked.push(path);
    if (path === "/auth/sign-in" && at.state !== "linked") return refusal();
    return Response.json({ challenge: "c", ticket: "t1", name: "alice", token: "t", ...at });
  };
  return { at, asked, post };
};

it("finishes a link whose page went away before the other device said yes", async () => {
  const store = memory();
  const { at, post } = linking();
  await personAt(post, store, () => "app.example").openLink({ name: "alice", link: "l1" });
  const key = store.link?.key.id;
  // the page is loaded again: another person object, the same browser
  const me = personAt(post, store, () => "app.example");
  expect(await me.resumeLink()).toMatchObject({ pending: { name: "alice", ticket: "t1" } });
  at.state = "linked";
  expect(await me.resumeLink()).toMatchObject({ signed: { name: "alice" } });
  expect(store.kept?.key.id).toBe(key);
  expect(store.link).toBeUndefined();
  expect(await me.resumeLink()).toBeUndefined();
});

it("drops an unfinished link that came to nothing, but keeps it while the host is away", async () => {
  const store = memory();
  const { at, post } = linking();
  let away = false;
  const me = personAt(
    async (path) => {
      if (away) throw new TypeError("Failed to fetch");
      return post(path);
    },
    store,
    () => "app.example",
  );
  await me.openLink({ name: "alice", link: "l1" });
  away = true;
  await expect(me.resumeLink()).rejects.toThrow("Failed to fetch");
  expect(store.link).toBeDefined();
  away = false;
  at.state = "declined";
  expect(await me.resumeLink()).toBeUndefined();
  expect(store.link).toBeUndefined();
});

it("gives up a link, and forgets one on taking an invite or signing out", async () => {
  const store = memory();
  const { asked, post } = linking();
  const me = personAt(post, store, () => "app.example");
  const open = () => me.openLink({ name: "alice", link: "l1" });
  await me.leaveLink(await open());
  expect(asked.at(-1)).toBe("/auth/link/answer");
  expect(store.link).toBeUndefined();
  await open();
  await me.enroll({ name: "alice", invite: "i1" });
  expect(store.link).toBeUndefined();
  await open();
  await me.forget();
  expect(store.link).toBeUndefined();
});

it("signing out removes this very device at the host, as signed by its own key", async () => {
  const store = memory();
  const { post, asked } = hostOf(() => Response.json({ name: "alice", token: "t" }));
  const me = personAt(post, store, () => "app.example");
  await me.enroll({ name: "alice", invite: "i1" });
  const id = store.kept?.key.id;
  await me.forget();
  expect(asked.at(-1)).toMatchObject({
    path: "/auth/devices/remove",
    body: { name: "alice", device: id, person: id, challenge: "c1" },
  });
});

/** A host's one link, open to one device; `lose` drops the next answer of the path it names. */
const strictHost = () => {
  const at = { state: "comparing", opener: "", lose: "", fail: 0 };
  const post = async (path: string, body: object) => {
    const { person } = body as { person?: string };
    if (path === "/auth/challenge") return Response.json({ challenge: "c" });
    if (at.fail) return Response.json({ error: { message: "Down" } }, { status: at.fail });
    if (path === "/auth/sign-in")
      return at.state === "linked" && person === at.opener
        ? Response.json({ name: "alice", token: "t" })
        : refusal();
    if (path === "/auth/link/open") {
      at.opener ||= person as string;
      if (at.opener !== person) at.state = "taken";
    }
    if (at.lose === path) {
      at.lose = "";
      throw new TypeError("Failed to fetch");
    }
    return at.state === "taken"
      ? Response.json({ error: { message: "Taken" } }, { status: 410 })
      : Response.json({ ticket: "t1", state: at.state });
  };
  return { at, post };
};
const LINK = { name: "alice", link: "l1" };

it("opens the same link again as the same device, also when the first answer was lost", async () => {
  const store = memory();
  const { at, post } = strictHost();
  const me = personAt(post, store, () => "app.example");
  at.lose = "/auth/link/open";
  await expect(me.openLink(LINK)).rejects.toThrow("Failed to fetch");
  expect(await me.openLink(LINK)).toMatchObject({ ticket: "t1" });
  expect(await me.openLink(LINK)).toMatchObject({ ticket: "t1" });
  expect(at.state).toBe("comparing");
});

it("goes on with the link of a lost answer after a reload, and only with that link", async () => {
  const store = memory();
  const { at, post } = strictHost();
  const me = personAt(post, store, () => "app.example");
  at.lose = "/auth/link/open";
  await expect(me.openLink(LINK)).rejects.toThrow();
  expect(await me.resumeLink("another")).toBeUndefined();
  expect(await me.resumeLink("l1")).toMatchObject({ pending: { ticket: "t1", link: "l1" } });
  at.state = "linked";
  expect(await me.resumeLink("l1")).toMatchObject({ signed: { name: "alice" } });
});

it("signs in when the other yes comes while it asks", async () => {
  const store = memory();
  const { at, post } = strictHost();
  const me = personAt(
    async (path, body) => {
      if (path === "/auth/link/state") at.state = "linked";
      return post(path, body);
    },
    store,
    () => "app.example",
  );
  await me.openLink(LINK);
  expect(await me.resumeLink()).toMatchObject({ signed: { name: "alice" } });
});

it("keeps the key of a link while the host fails", async () => {
  const store = memory();
  const { at, post } = strictHost();
  const me = personAt(post, store, () => "app.example");
  await me.openLink(LINK);
  at.fail = 503;
  await expect(me.resumeLink()).rejects.toMatchObject({ status: 503 });
  expect(store.link).toBeDefined();
});

/** An authenticator that holds one passkey of `name`, and signs anything. */
const authenticator = (name = "ann") => {
  const signed: string[] = [];
  const passkeys = (): Passkeys => ({
    create: async () => ({ id: "p1", publicKey: "pk", algorithm: -7 }),
    sign: async (challenge) => {
      signed.push(challenge);
      return { name, id: "p1", clientData: "c", authenticatorData: "a", signature: "s" };
    },
  });
  return { signed, passkeys };
};

it("signs a new browser in with a passkey, which vouches for the key it made", async () => {
  const store = memory();
  const host = hostOf(() => Response.json({ name: "ann", token: "t1" }));
  const { signed, passkeys } = authenticator();
  const keep = vi.fn(() => undefined);
  const who = personAt(host.post, store, () => "app.example", undefined, keep, passkeys);
  expect(await who.openWithPasskey()).toMatchObject({ name: "ann" });
  const [opened, signedIn] = host.asked;
  expect(opened?.path).toBe("/auth/passkeys/open");
  const device = opened?.body.device as string;
  expect(signed).toEqual([
    await passkeyChallenge({ host: "app.example", device, challenge: "c1" }),
  ]);
  expect(signedIn).toMatchObject({ path: "/auth/sign-in", body: { name: "ann", person: device } });
  expect(store.kept).toMatchObject({ name: "ann", key: { id: device } });
  expect(keep).toHaveBeenCalled();
});

it("keeps nothing when the host refuses the passkey", async () => {
  const store = memory();
  const host = hostOf(() => Response.json({ error: "This passkey…" }, { status: 401 }));
  const { passkeys } = authenticator();
  const who = personAt(host.post, store, () => "app.example", undefined, undefined, passkeys);
  await expect(who.openWithPasskey()).rejects.toThrow("This passkey…");
  expect(store.kept).toBeUndefined();
});

it("knows a host without passkeys by its answer", async () => {
  const store = memory();
  const host = hostOf(() => Response.json({ name: "ann", token: "t", devices: [] }));
  const who = personAt(host.post, store, () => "app.example");
  await who.enroll({ name: "ann", invite: "i" });
  expect(await who.ways()).toEqual({ devices: [], passkeys: [] });
});

it("takes a name with a new key when the one kept here was somebody else's", async () => {
  const store = memory();
  const replies = [
    () => Response.json({ name: "ann", token: "t" }),
    () => Response.json({ error: "a new key is needed" }, { status: 422 }),
    () => Response.json({ name: "bob", token: "t" }),
  ];
  const host = hostOf(() => (replies.shift() as () => Response)());
  const who = personAt(host.post, store, () => "app.example");
  await who.enroll({ name: "ann", invite: "i" });
  const ann = store.kept?.key.id;
  expect(await who.enroll({ name: "bob", invite: "j" })).toMatchObject({ name: "bob" });
  expect(store.kept?.name).toBe("bob");
  expect(store.kept?.key.id).not.toBe(ann);
  expect(host.asked.map((a) => a.body.person)).toEqual([ann, ann, store.kept?.key.id]);
});

it("asks the browser to keep its data, and goes on when it says no or cannot", async () => {
  const persist = vi
    .fn<() => Promise<boolean>>()
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error("no"));
  const join = async () => {
    const store = memory();
    const host = hostOf(() => Response.json({ name: "ann", token: "t" }));
    const who = personAt(host.post, store, () => "app.example");
    await who.enroll({ name: "ann", invite: "i" });
    expect(store.kept?.name).toBe("ann");
    const { key } = store.kept as KeptPerson;
    expect(await who.finishLink({ name: "ann", key })).toMatchObject({ name: "ann" });
  };
  try {
    vi.stubGlobal("navigator", { userAgent: "", storage: { persist } });
    await join(); // a no, then a failure
    expect(persist).toHaveBeenCalledTimes(2);
    vi.stubGlobal("navigator", { userAgent: "" });
    await join(); // a browser without it
  } finally {
    vi.unstubAllGlobals();
  }
});

it("deletes what the browser keeps of the person when it signs out, and nothing else", async () => {
  const names = [`${PERSONAL_DATABASE}word-drafts`, "statewalker-person", "of-the-app"];
  const gone: string[] = [];
  vi.stubGlobal("indexedDB", {
    databases: async () => names.map((name) => ({ name, version: 1 })),
    deleteDatabase(name: string) {
      gone.push(name);
      const req = { onsuccess: () => {} };
      queueMicrotask(() => req.onsuccess());
      return req;
    },
  });
  try {
    const { post } = hostOf(() => Response.json({}));
    await personAt(post, memory(), () => "app.example").forget();
    expect(gone).toEqual([`${PERSONAL_DATABASE}word-drafts`]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("loses neither name when the host's answer to a second one is lost", async () => {
  const ok = (name: string) => () => Response.json({ name, token: "t" });
  const no = (status: number) => () => Response.json({ error: "no" }, { status });
  /** Ann opens an invite for bob: `then` are the host's answers after it wants a new key. */
  const taking = async (...then: (() => Response)[]) => {
    const store = memory();
    const replies = [ok("ann"), no(422), ...then];
    const host = hostOf(() => (replies.shift() as () => Response)());
    const who = personAt(host.post, store, () => "app.example");
    await who.enroll({ name: "ann", invite: "i" });
    const ann = store.kept?.key.id;
    await expect(who.enroll({ name: "bob", invite: "j" })).rejects.toThrow();
    return { store, who, ann, bob: host.asked.at(-1)?.body.person };
  };
  const away = () => {
    throw new TypeError("Failed to fetch");
  };
  // the host took it, and its answer was lost: the same key asks again, or signs in
  const again = await taking(no(502), ok("bob"));
  await again.who.enroll({ name: "bob", invite: "j" });
  expect(again.store.kept).toMatchObject({ name: "bob", key: { id: again.bob } });
  expect(again.store.kept?.before).toBeUndefined();
  const later = await taking(no(502), ok("bob"));
  await later.who.signIn();
  expect(later.store.kept).toMatchObject({ name: "bob", key: { id: later.bob } });
  expect(later.store.kept?.before).toBeUndefined();
  // it never heard of it, and the invite ended since: ann is still there
  const ended = await taking(away, no(410));
  await expect(ended.who.enroll({ name: "bob", invite: "j" })).rejects.toThrow();
  expect(ended.store.kept).toMatchObject({ name: "ann", key: { id: ended.ann } });
  const back = await taking(away, no(401), ok("ann"));
  expect(await back.who.signIn()).toMatchObject({ name: "ann" });
  expect(back.store.kept).toMatchObject({ name: "ann", key: { id: back.ann } });
});

it("starts under the name the host makes, with the same key when the answer was lost", async () => {
  const store = memory();
  let lost = true;
  const { post, asked } = hostOf(() => {
    if (!lost) return Response.json({ name: "quiet-harbour-4821", token: "t", visitor: true });
    lost = false;
    throw new TypeError("Failed to fetch");
  });
  const me = personAt(post, store, () => "app.example");
  await expect(me.start()).rejects.toThrow("Failed to fetch");
  expect(await me.name()).toBeFalsy();
  expect(await me.start()).toMatchObject({ name: "quiet-harbour-4821", visitor: true });
  expect(await me.name()).toBe("quiet-harbour-4821");
  expect(asked.map((a) => a.path)).toEqual(["/auth/enter", "/auth/enter"]);
  expect(asked[0]?.body.person).toBe(asked[1]?.body.person);
});
