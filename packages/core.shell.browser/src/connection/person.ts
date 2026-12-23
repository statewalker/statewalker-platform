// The person who uses this browser, on a host where people sign in with their key
// (@statewalker/core.sdk/access/sign-in): the key pair is made here and kept in this browser's
// IndexedDB, under the page's address; the host learns the public key only.

import { failureOf } from "@statewalker/core.sdk";
import { type ProofSubject, proofOf } from "@statewalker/core.sdk/access/sign-in";
import { exportPersonKey, generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";

/** Who this browser signs in as: the name on this host and the key that opens it. */
export interface KeptPerson {
  name: string;
  key: PersonKey;
}

/** Where the person is kept: this browser's IndexedDB; a test gives another. */
export interface PersonStore {
  get(): Promise<KeptPerson | undefined>;
  put(person: KeptPerson): Promise<void>;
  delete(): Promise<void>;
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
};

export interface SignedIn {
  name: string;
  token: string;
  /** The app runtime they were invited to. */
  runtime?: string;
}

/** What an invite gives, as the host says before anybody takes it. */
export interface Invitation {
  name: string;
  /** The app runtime it was made in, who made it, and the level it gives there; none for an invite
   * of the host's keeper. */
  runtime?: string;
  by?: string;
  level?: "read" | "write" | "admin";
  state: "waiting" | "accepted" | "declined" | "expired" | "cancelled";
}

/** Tells the other tabs of this browser that it signed out: each still holds a session. */
const SIGNED_OUT = "statewalker:signed-out";

/** Hears a sign-out in another tab. */
export function onSignedOut(listener: () => void): () => void {
  const channel = new BroadcastChannel(SIGNED_OUT);
  channel.onmessage = listener;
  return () => channel.close();
}

/** The person of this browser, signing in through `post` (a request to the host). */
export function personAt(
  post: (path: string, body: object) => Promise<Response>,
  store: PersonStore = browserPerson,
  host = () => location.host,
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
    return (await ask(path, { ...body, person: key.id, challenge, signature })) as SignedIn;
  };
  return {
    /** The name this browser signs in under; undefined when it has none. */
    name: async () => (await store.get())?.name,
    /** Signs this browser out for good: its key is deleted, and no other copy of it exists. */
    async forget(): Promise<void> {
      await store.delete();
      const channel = new BroadcastChannel(SIGNED_OUT);
      channel.postMessage(true);
      channel.close();
    },
    /** Signs in with this browser's key; throws when it has none, or the host refuses it. */
    async signIn(): Promise<SignedIn> {
      const me = await store.get();
      if (!me) throw new Error("Nobody is signed in in this browser");
      return prove("/auth/sign-in", me.key, "sign-in", me.name, { name: me.name });
    },
    /** What `invite` gives; throws for one the host does not know, or that ended. */
    invited: async (invite: string) => (await ask("/auth/invited", { invite })) as Invitation,
    /** Says no to `invite`: it opens nothing any more. */
    async decline(invite: string): Promise<void> {
      await ask("/auth/decline", { invite });
    },
    /** Takes the name of `invite` for this browser's key, made now unless it has one. The key is
     * kept before the host hears of it: an answer lost on the way loses nothing. */
    async enroll({ name, invite }: { name: string; invite: string }): Promise<SignedIn> {
      const before = await store.get();
      const key = before?.key ?? (await newKey());
      await store.put({ name, key });
      const signed = await prove("/auth/enroll", key, "enroll", invite, { invite }).catch(
        async (e) => {
          // refused: this browser stays who it was
          if (before && typeof e.status === "number") await store.put(before);
          throw e;
        },
      );
      // the host's word on the name, over the link's
      if (signed.name !== name) await store.put({ name: signed.name, key });
      return signed;
    },
  };
}
