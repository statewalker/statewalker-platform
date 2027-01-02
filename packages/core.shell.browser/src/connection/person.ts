// The person who uses this browser, on a host where people sign in with their key
// (@statewalker/core.sdk/access/sign-in): the key pair is made here and kept in this browser's
// IndexedDB, under the page's address; the host learns the public key only.

import { ownNameOf } from "@statewalker/core.host/page";
import { failureOf } from "@statewalker/core.sdk";
import { passkeyChallenge, passkeyName } from "@statewalker/core.sdk/access/passkey";
import {
  deviceSubject,
  ENTER,
  type KeeperAsk,
  type ProofSubject,
  proofOf,
  setupSubject,
} from "@statewalker/core.sdk/access/sign-in";
import { exportPersonKey, generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { browserPasskeys, PasskeyError } from "./passkey.js";

/** Who this browser signs in as: the name on this host and the key that opens it. An empty name: the
 * host was asked for one (`start`), and its answer did not come. */
export interface KeptPerson {
  name: string;
  key: PersonKey;
  /** Who it was, while the host has not said whether the name is theirs (`enroll`). */
  before?: Pick<KeptPerson, "name" | "key" | "alone">;
  /** The name is the one that its key gives this browser (`ownNameOf`), which no host was asked for:
   * what runs in this browser without one is under it. */
  alone?: true;
}

/** The new device's side of a link not finished yet: its key must outlive the page, since the other
 * device may say yes while this one is reloading. */
export interface PendingLink extends KeptPerson {
  link: string;
  /** None until the host answered: the link may be open there all the same. */
  ticket?: string;
}
export type OpenedLink = PendingLink & { ticket: string };

/** Where the person is kept: this browser's IndexedDB; a test gives another. */
export interface PersonStore {
  get(): Promise<KeptPerson | undefined>;
  put(person: KeptPerson): Promise<void>;
  delete(): Promise<void>;
  pending(): Promise<PendingLink | undefined>;
  /** Keeps a link to finish later; undefined: there is none any more. */
  setPending(link: PendingLink | undefined): Promise<void>;
}

/** A key pair made here whose private key signs but cannot be read back: a script on the page may
 * use it while it runs there, never carry it away. */
async function newKey(): Promise<PersonKey> {
  const made = await generatePersonKey();
  const pkcs8 = (await exportPersonKey(made)) as Uint8Array<ArrayBuffer>;
  const kept = await crypto.subtle.importKey("pkcs8", pkcs8, "Ed25519", false, ["sign"]);
  pkcs8.fill(0);
  return { ...made, privateKey: kept };
}

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const objects = async (mode: IDBTransactionMode) => {
  const req = indexedDB.open("statewalker-person", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("person");
  return (await request(req)).transaction("person", mode).objectStore("person");
};

/** Makes `change` and waits until the browser has written it. */
async function write(change: (store: IDBObjectStore) => void): Promise<void> {
  const store = await objects("readwrite");
  change(store);
  await new Promise<void>((resolve, reject) => {
    store.transaction.oncomplete = () => resolve();
    store.transaction.onerror = () => reject(store.transaction.error);
    store.transaction.onabort = () => reject(store.transaction.error);
  });
}

export const browserPerson: PersonStore = {
  get: async () => request((await objects("readonly")).get("me")),
  put: (person) => write((store) => store.put(person, "me")),
  delete: () => write((store) => store.delete("me")),
  pending: async () => request((await objects("readonly")).get("pending")),
  setPending: (link) =>
    write((store) => (link ? store.put(link, "pending") : store.delete("pending"))),
};

/** The beginning of the names of the browser's databases that hold something of the person who uses
 * it, such as words not saved yet: signing out deletes them. */
export const PERSONAL_DATABASE = "statewalker-personal:";

async function forgetPersonal(): Promise<void> {
  const all = (await globalThis.indexedDB?.databases?.()) ?? [];
  await Promise.all(
    all.map(
      ({ name }) =>
        new Promise<void>((done) => {
          if (!name?.startsWith(PERSONAL_DATABASE)) return done();
          const req = indexedDB.deleteDatabase(name);
          // blocked: another tab has it open for a moment, and it is deleted right after
          req.onsuccess = req.onerror = req.onblocked = () => done();
        }),
    ),
  );
}

export interface SignedIn {
  name: string;
  token: string;
  /** The app runtime they were invited to. */
  runtime?: string;
  /** They keep the host: they invite others and block them. */
  keeper?: boolean;
  /** They came by themselves, and no keeper trusts them yet. */
  visitor?: boolean;
  /** The visitors who signed in as them: what these made is theirs. */
  also?: string[];
  /** The one of this browser, when that was just now. */
  added?: string;
}

/** A key that opens somebody's name: a browser's, or a passkey. */
export interface HostKey {
  key: string;
  kind: "device" | "passkey";
  label: string;
  added?: number;
  used?: number;
}

/** What somebody may have on the host, storage in bytes. What is absent has no limit. */
export interface HostLimit {
  applications?: number;
  storage?: number;
}

/** An application of anybody, as a keeper finds it. */
export interface FoundApplication {
  id: string;
  name: string;
  owner: string;
  members: string[];
  used: number;
  bytes: number;
  /** In this month. */
  requests: number;
  modelTokens: number;
  /** Deleted, and can be restored until then. */
  removed?: number;
}

/** The people of the host and the invites that wait, as a keeper sees them. */
export interface HostPeople {
  people: {
    name: string;
    keeper?: boolean;
    visitor?: boolean;
    added: number;
    seen?: number;
    blocked?: number;
    /** What is theirs here (none of these from a host of an earlier version). */
    applications?: number;
    bytes?: number;
    /** When they, or anybody in their applications, were here last. */
    used?: number;
    keys?: HostKey[];
  }[];
  invites: {
    id: string;
    name: string;
    by: string;
    expires: number;
    keeper?: boolean;
    recover?: boolean;
  }[];
  /** What was made, when asked to invite: the only time it is told. */
  invite?: string;
  limits?: { visitor: HostLimit; person: HostLimit };
  /** Visitors who did nothing for so many days are deleted every night. */
  cleanAfter?: number;
  /** When asked for `applications`: a part of them, and how many and how large all are. */
  found?: { applications: FoundApplication[]; total: number; bytes: number };
  /** When asked to `clean-up`: who is, or was, deleted. */
  idle?: { name: string; used: number; applications: number; bytes: number }[];
}

/** What an invite gives, as the host says before anybody takes it. */
export interface Invitation {
  name: string;
  /** The app runtime it was made in, who made it, and the level it gives there. An invite to the
   * host alone has at most who made it. */
  runtime?: string;
  by?: string;
  level?: "read" | "write" | "admin";
  state: "waiting" | "accepted" | "declined" | "expired" | "cancelled";
}

/** A browser that opens the person's name, as the host lists it. */
export interface PersonDevice {
  key: string;
  label: string;
  added?: number;
  seen?: number;
  /** This very browser. */
  here: boolean;
}

/** A passkey that opens the person's name in a new browser, as the host lists it. */
export interface PersonPasskey {
  id: string;
  label: string;
  added: number;
  used?: number;
}

/** What opens the person's name. */
export interface Ways {
  devices: PersonDevice[];
  passkeys: PersonPasskey[];
}

/** Where linking another device stands, for the side that asks. */
export interface DeviceLinkState {
  state: "waiting" | "comparing" | "linked" | "declined" | "taken" | "expired";
  code?: string;
  device?: { key: string; label: string };
  confirmed?: boolean;
}

/** One side of a link: `name` and what the host knows it by. */
export interface LinkSide {
  name: string;
  ticket: string;
}

/** What this browser calls itself in the list of devices: "Chrome on Android". */
export function deviceLabel(agent: string): string {
  const first = (names: [RegExp, string][]) => names.find(([is]) => is.test(agent))?.[1];
  const browser = first([
    [/Edg/, "Edge"],
    [/OPR|Opera/, "Opera"],
    [/Firefox|FxiOS/, "Firefox"],
    [/Chrome|CriOS/, "Chrome"],
    [/Safari/, "Safari"],
  ]);
  const system = first([
    [/Android/, "Android"],
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Windows/, "Windows"],
    [/Mac OS/, "Mac"],
    [/CrOS/, "ChromeOS"],
    [/Linux/, "Linux"],
  ]);
  return [browser, system].filter(Boolean).join(" on ");
}

/** Tells the other tabs of this browser that it signed out: each still holds a session. */
const SIGNED_OUT = "statewalker:signed-out";

/** Hears a sign-out in another tab. */
export function onSignedOut(listener: () => void): () => void {
  const channel = new BroadcastChannel(SIGNED_OUT);
  channel.onmessage = listener;
  return () => channel.close();
}

const usable = <T>(passkeys: T | undefined): T => {
  if (!passkeys) throw new PasskeyError("cancelled");
  return passkeys;
};

/** Whether the host said no, rather than being away or failing. */
const refusedBy = (e: unknown) => {
  const { status } = e as { status?: number };
  return status !== undefined && status < 500;
};

/** Asks the browser not to clear what it keeps for this address when its disk runs low: the key may
 * be the only one. It may say no, or ask the person. */
const keepStorage = () => void globalThis.navigator?.storage?.persist?.().catch(() => false);

/** Whether this browser is the only way into the name: no passkey, and no other
 * device that signed in since it was added (or was there before the host kept when); one whose link
 * never came to its end is none. */
export const isOnlyWay = ({ devices, passkeys }: Ways): boolean =>
  !passkeys.length && !devices.some((d) => !d.here && (d.seen || !d.added));

/** The person of this browser, signing in through `post` (a request to the host). */
export function personAt(
  post: (path: string, body: object) => Promise<Response>,
  store: PersonStore = browserPerson,
  host = () => location.host,
  label = () => deviceLabel(navigator.userAgent),
  keep = keepStorage,
  passkeys = browserPasskeys,
) {
  const ask = async (path: string, body: object) => {
    const res = await post(path, body);
    const reply = await res.json().catch(() => undefined);
    if (!res.ok) throw failureOf(reply, res.status);
    return reply;
  };
  /** Signs a fresh challenge and sends the proof. */
  const prove = async (
    path: string,
    key: PersonKey,
    purpose: ProofSubject["purpose"],
    subject: string,
    body: object,
  ) => {
    const { challenge } = (await ask("/auth/challenge", {})) as { challenge: string };
    const signature = await proofOf(key, { purpose, host: host(), subject, challenge });
    return ask(path, { ...body, person: key.id, challenge, signature });
  };
  const me = async () => {
    const kept = await store.get();
    if (!kept || kept.alone) throw new Error("Nobody is signed in in this browser");
    return kept;
  };
  /** Asks something of the person's devices, as this one. */
  const asDevice = async (
    path: string,
    what: Parameters<typeof deviceSubject>[0],
    body: object = {},
    device = "",
  ) => {
    const { name, key } = await me();
    return prove(path, key, "device", deviceSubject(what, name, device), { name, ...body });
  };
  const listed = async (reply: unknown): Promise<Ways> => {
    const here = (await me()).key.id;
    // a host of an earlier version has no passkeys
    const { devices, passkeys = [] } = reply as {
      devices: Omit<PersonDevice, "here">[];
      passkeys?: PersonPasskey[];
    };
    return { devices: devices.map((d) => ({ ...d, here: d.key === here })), passkeys };
  };
  /** Takes `name` for this browser's key, made now unless it has one that the host takes: `take` asks
   * the host, with that key. The key is kept before the host hears of it, beside who this browser
   * was: an answer lost on the way loses nothing. */
  const become = async (
    name: string,
    take: (key: PersonKey) => Promise<SignedIn>,
  ): Promise<SignedIn> => {
    const kept = await store.get();
    const was = kept && {
      name: kept.name,
      key: kept.key,
      ...(kept.alone ? { alone: kept.alone } : {}),
    };
    const before = kept?.before ?? was;
    let key = kept?.key ?? (await newKey());
    const asked = async () => {
      await store.put({ name, key, ...(before ? { before } : {}) });
      return take(key);
    };
    const signed = await asked()
      .catch(async (e) => {
        // the key kept here was somebody else's (422): the name takes a new one
        if (!before || e.status !== 422) throw e;
        key = await newKey();
        return asked();
      })
      .catch(async (e) => {
        // refused: this browser stays who it was
        if (refusedBy(e)) await (before ? store.put(before) : store.delete());
        throw e;
      });
    // the host's word on the name, over the link's
    if (before || signed.name !== name) await store.put({ name: signed.name, key });
    // whoever they were becoming, they are this name now
    await store.setPending(undefined);
    keep();
    return signed;
  };
  return {
    /** The name this browser signs in under; undefined when it has none. */
    name: async () => {
      const kept = await store.get();
      return kept?.alone ? undefined : kept?.name;
    },
    /** Who this browser is where no host is asked: the name it signs in under, else the one that its
     * key gives it, made now if it has none. */
    async own(): Promise<string> {
      const kept = await store.get();
      if (kept?.name) return kept.name;
      const key = kept?.key ?? (await newKey());
      const name = await ownNameOf(key.id);
      // (a host was asked for a name, and has not answered: that stays so)
      if (!kept) await store.put({ name, key, alone: true });
      return name;
    },
    /** Whether `name` is the one this browser's key gives it. */
    async isOwn(name: string): Promise<boolean> {
      const kept = await store.get();
      return !!kept && (await ownNameOf(kept.key.id)) === name;
    },
    /** Signs this browser out for good: its key is deleted, and no other copy of it exists, and so is
     * what fragments kept of the person here (`PERSONAL_DATABASE`). The host
     * forgets it too if it can: not the only one, whose name then waits for a recovery. */
    async forget(): Promise<void> {
      const kept = await store.get();
      if (kept && !kept.alone)
        await asDevice(
          "/auth/devices/remove",
          "remove",
          { device: kept.key.id },
          kept.key.id,
        ).catch(() => {}); // away, or refused: without its key the device opens nothing anyway
      await store.delete();
      await store.setPending(undefined);
      const channel = new BroadcastChannel(SIGNED_OUT);
      channel.postMessage(true);
      channel.close();
      await forgetPersonal().catch(() => {});
    },
    /** Signs in with this browser's key; throws when it has none, or the host refuses it. A name it
     * was taking when the answer was lost is theirs if the host says so now; else it is who it was.
     * `own`: what this browser made under its own name (`own`) is theirs there too. */
    async signIn({ own = false } = {}): Promise<SignedIn> {
      const { name, key, before } = await me();
      const body = { name, label: label(), ...(own ? { own } : {}) };
      try {
        const signed = (await prove("/auth/sign-in", key, "sign-in", name, body)) as SignedIn;
        if (before) await store.put({ name, key });
        return signed;
      } catch (e) {
        if (!before || !refusedBy(e)) throw e;
        await store.put(before);
        return this.signIn({ own });
      }
    },
    /** The devices and the passkeys that open the person's name. */
    ways: async () => listed(await asDevice("/auth/devices", "list")),
    /** Takes the name away from another device; answers with those left. */
    removeDevice: async (device: string) =>
      listed(await asDevice("/auth/devices/remove", "remove", { device }, device)),
    /** Whether this browser can use passkeys at this address. */
    hasPasskeys: () => !!passkeys(),
    /** Makes a passkey that opens the name in any browser that has it; answers with what opens it
     * now. */
    async addPasskey(): Promise<Ways> {
      const { name } = await me();
      const known = (await this.ways()).passkeys.map((p) => p.id);
      const made = await usable(passkeys()).create(name, known);
      const body = { ...made, label: label() };
      const subject = await passkeyName(made);
      return listed(await asDevice("/auth/passkeys/add", "add-passkey", body, subject));
    },
    /** Takes the name away from a passkey; answers with what opens it now. */
    removePasskey: async (passkey: string) =>
      listed(await asDevice("/auth/passkeys/remove", "remove-passkey", { passkey }, passkey)),
    /** Signs this browser in with a passkey the person chooses: it gets a key of its own, which
     * signs it in from then on. */
    async openWithPasskey(): Promise<SignedIn> {
      const key = (await store.get())?.key ?? (await newKey());
      const { challenge } = (await ask("/auth/challenge", {})) as { challenge: string };
      const asked = await passkeyChallenge({ host: host(), device: key.id, challenge });
      const proof = await usable(passkeys()).sign(asked);
      const body = { ...proof, device: key.id, label: label(), challenge };
      const { name } = (await ask("/auth/passkeys/open", body)) as { name: string };
      return this.finishLink({ name, key });
    },
    /** Starts linking another device: what its link holds, and this side of it. */
    async startLink(): Promise<LinkSide & { link: string; expires: number }> {
      const { name } = await me();
      const started = (await asDevice("/auth/link", "link")) as {
        link: string;
        ticket: string;
        expires: number;
      };
      return { name, ...started };
    },
    /** Opens a link on the new device, with the key it has or makes now. Who is signed in here stays
     * so until `finishLink`. */
    async openLink({ name, link }: { name: string; link: string }): Promise<OpenedLink> {
      // the key it tried with before: with another one it would be a second device to the host
      const key = (await store.get())?.key ?? (await store.pending())?.key ?? (await newKey());
      await store.setPending({ name, key, link });
      const body = { name, link, device: key.id, label: label() };
      const subject = deviceSubject("link", name, link);
      const { ticket } = (await prove("/auth/link/open", key, "device", subject, body).catch(
        async (e) => {
          if (refusedBy(e)) await store.setPending(undefined);
          throw e;
        },
      )) as { ticket: string };
      const pending = { name, key, link, ticket };
      await store.setPending(pending);
      return pending;
    },
    /** Where the link stands. */
    linkState: async ({ name, ticket }: LinkSide) =>
      (await ask("/auth/link/state", { name, ticket })) as DeviceLinkState,
    /** This side's answer to "are the digits the same?". The device that made the link says for
     * which `device`: it signs it. */
    async answerLink({ name, ticket }: LinkSide, yes: boolean, device?: string) {
      const body = { ticket, yes };
      return (await (yes && device
        ? asDevice("/auth/link/answer", "approve", { ...body, device }, device)
        : ask("/auth/link/answer", { name, ...body }))) as DeviceLinkState;
    },
    /** The new device, linked: it keeps the name, and signs in. */
    async finishLink({ name, key }: { name: string; key: PersonKey }): Promise<SignedIn> {
      const body = { name, label: label() };
      const signed = (await prove("/auth/sign-in", key, "sign-in", name, body)) as SignedIn;
      await store.put({ name, key });
      await store.setPending(undefined);
      keep();
      return signed;
    },
    /** Gives up a link opened here: the other device hears a no, if the host can be reached. */
    async leaveLink(side: LinkSide): Promise<void> {
      await store.setPending(undefined);
      await this.answerLink(side, false).catch(() => {});
    },
    /** The link this browser opened before its page went away, or only `link` when given: `signed`
     * when both sides had agreed since, `pending` while they still compare; undefined when there is
     * none, or it came to nothing. */
    async resumeLink(
      link?: string,
    ): Promise<{ signed?: SignedIn; pending?: OpenedLink } | undefined> {
      const kept = await store.pending();
      if (!kept || (link && link !== kept.link)) return undefined;
      const unlessRefused = (e: unknown) => {
        if (!refusedBy(e)) throw e;
        return undefined;
      };
      const finish = () => this.finishLink(kept).catch(unlessRefused);
      const signed = await finish();
      if (signed) return { signed };
      const { ticket } = kept.ticket
        ? kept
        : ((await this.openLink(kept).catch(unlessRefused)) ?? {});
      const state =
        ticket && (await this.linkState({ name: kept.name, ticket }).catch(unlessRefused))?.state;
      if (ticket && state === "comparing") return { pending: { ...kept, ticket } };
      // the other device's yes may have come in between
      const late = state === "linked" ? await finish() : undefined;
      if (late) return { signed: late };
      await store.setPending(undefined);
      return undefined;
    },
    /** What `invite` gives; throws for one the host does not know, or that ended. */
    invited: async (invite: string) => (await ask("/auth/invited", { invite })) as Invitation,
    /** Says no to `invite`: it opens nothing any more. */
    async decline(invite: string): Promise<void> {
      await ask("/auth/decline", { invite });
    },
    /** Takes the name of `invite` in this browser. */
    enroll: ({ name, invite }: { name: string; invite: string }): Promise<SignedIn> =>
      become(
        name,
        async (key) =>
          (await prove("/auth/enroll", key, "enroll", invite, {
            invite,
            label: label(),
          })) as SignedIn,
      ),
    /** Starts on an open host, without an invite: with the key kept here, or one made now, whose name
     * the host makes. */
    start: () =>
      become(
        "",
        async (key) =>
          (await prove("/auth/enter", key, "enroll", ENTER, { label: label() })) as SignedIn,
      ),
    /** Takes `name` on a new host that nobody has come to, as its keeper. */
    setUp: (name: string): Promise<SignedIn> =>
      become(
        name,
        async (key) =>
          (await prove("/auth/setup", key, "enroll", setupSubject(name), {
            name,
            label: label(),
          })) as SignedIn,
      ),
    /** What a keeper asks of the host's people, `about` a name or an invite's id. */
    people: async (what: KeeperAsk, about = ""): Promise<HostPeople> =>
      (await asDevice("/auth/people", what, { ask: what, about }, about)) as HostPeople,
  };
}
