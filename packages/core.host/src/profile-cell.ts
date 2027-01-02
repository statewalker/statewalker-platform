// PROTOTYPE: the user's profile, one Durable Object per user: settings, the
// vault, and the person who signs in under this name: their public key, and those of their devices.
//
// Sources: system.profile (device-local Web Storage + vault: fragments/system.profile/src/
// {index,secrets,key-store}.ts), system.settings (settings/<fragment-id>), workspace.core
// Settings/Secrets (clear-text JSON files: packages/workspace.core/src/public/types/
// {settings,secrets}.ts), kernel-legacy.core AppRuntimeHost.profile.getSetting.
//
// Decision tested (docs/platform-notes.md §4): the profile lives on the server, but the vault is opaque to it.
// It stores a header (salt, wrapped data key) and sealed values; the client unlocks
// (core.shell.browser). So nothing here can read a secret, before or after eviction.

import type { Kv } from "@statewalker/core.sdk";
import type { Passkey } from "@statewalker/core.sdk/access/passkey";
import { principalOf } from "@statewalker/core.sdk/access/sign-in";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { type ApplicationFacts, Applications, type MonthOfUse } from "./applications.js";
import type { Env } from "./env.js";
import { type HostKey, HostKeys } from "./host-keys.js";
import { cleanUp, type Idle } from "./keeping.js";
import { sqlKv } from "./kv.js";
import { type Joining, type KeeperAct, People } from "./people.js";
import type { AlarmPort } from "./runtime-cell.js";
import type { Counts } from "./use.js";

/** A browser that opens a name, by the public key it made and keeps. */
export interface Device {
  key: string;
  /** What it calls itself ("Chrome on Android"); "" for one that never said. */
  label: string;
  /** When it was added, and when it last signed in (ms since the epoch); none: before this was
   * kept. */
  added?: number;
  seen?: number;
}

/** A passkey that lets a new browser open a name. */
export interface KeptPasskey extends Passkey {
  /** The browser it was added in. */
  label: string;
  added: number;
  /** When it last let a browser in. */
  used?: number;
}

/** A visitor who signed in as somebody (people.ts `join`): their name, and the key that what others
 * shared with them names. */
export interface Also {
  name: string;
  key?: string;
}

/** Where linking a device stands. Both screens show `code`; the device is added once both said yes. */
export interface LinkState {
  state: "waiting" | "comparing" | "linked" | "declined" | "taken" | "expired";
  code?: string;
  /** The device that opened the link. */
  device?: { key: string; label: string };
  /** Whether this side said yes already. */
  confirmed?: boolean;
}

interface StoredLink {
  link: string;
  /** What each side proves itself with, once it has it. */
  keeper: string;
  mover?: string;
  /** The device that made the link: while it opens the name, the link holds. */
  from: string;
  expires: number;
  code?: string;
  device?: { key: string; label: string };
  yes: ("keeper" | "mover")[];
  ended?: "linked" | "declined" | "taken";
}

/** How long a device's link works, and how many devices may open a name. */
const LINK_MS = 10 * 60_000;
const MAX_DEVICES = 20;
const MAX_PASSKEYS = 20;
const MAX_LABEL = 80;
/** How many visitors may have become one person: each is named in every token of theirs. */
const MAX_ALSO = 20;

const secret = () => `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
/** Six digits, as "482 193". */
const newCode = () => {
  const n = (crypto.getRandomValues(new Uint32Array(1))[0] as number) % 1_000_000;
  return String(n)
    .padStart(6, "0")
    .replace(/^(...)/, "$1 ");
};
const labelOf = (label: unknown) =>
  typeof label === "string" ? label.trim().slice(0, MAX_LABEL) : "";

export class ProfileCell {
  readonly kv: Kv;
  readonly #host: People;
  readonly #applications: Applications;
  readonly #keys: HostKeys;

  /** `host`: the host's timer for this object, and its other objects: what the one of the host's
   * people cleans up with (keeping.ts). */
  constructor(
    storage: DoSqlStorage,
    private readonly host: {
      alarms?: AlarmPort;
      env?: Pick<Env, "RUNTIME" | "PROFILE" | "AUTH_OPEN">;
    } = {},
  ) {
    this.kv = sqlKv(storage.sql);
    this.#keys = new HostKeys(storage.sql);
    this.#host = new People(this.kv);
    this.#applications = new Applications(storage.sql);
  }

  getSetting(key: string) {
    return this.kv.get(`setting/${key}`);
  }

  setSetting(key: string, value: unknown) {
    if (value == null) this.kv.delete(`setting/${key}`);
    else this.kv.put(`setting/${key}`, value);
  }

  /** Changes one item of a setting that is a list of named things (the user's mounts), in one step:
   * their runtimes, each an object of its own, may change it at the same time. `change`: with a
   * `name`, a new item, refused when its name is taken; else the fields that change of the one there
   * is; null removes it. */
  setNamed(key: string, name: string, change: object | null) {
    const items = (this.getSetting(key) ?? []) as { name: string }[];
    const at = items.findIndex((i) => i.name === name);
    if (change && "name" in change) {
      if (at >= 0) throw new Error(`There is a "${name}" already, in ${key}`);
      items.push({ ...change, name });
    } else if (at < 0) return;
    else if (change) items[at] = { ...(items[at] as { name: string }), ...change };
    else items.splice(at, 1);
    this.setSetting(key, items.length ? items : null);
  }

  /** The runtimes this user (or team) may reach: theirs, and those shared with them
   * (statewalker/statewalker-root#834, host.json). An index only: each runtime decides again. */
  runtimes(): string[] {
    return this.kv.list("runtime/").map(([k]) => k.slice("runtime/".length));
  }

  listRuntime(id: string) {
    this.kv.put(`runtime/${id}`, true);
  }

  /** Lists runtime `id`, which is not made yet, unless `most` are there, those on loan too: false
   * then. */
  reserveRuntime(id: string, most: number): boolean {
    if (!this.mayHave(id, most)) return false;
    this.listRuntime(id);
    return true;
  }

  /** Whether `id` is one of this person's, or one more would be no more than `most`. */
  mayHave(id: string, most: number): boolean {
    const all = new Set([...this.runtimes(), ...this.kv.list("lent/").map(([k]) => k.slice(5))]);
    return all.has(id) || all.size < most;
  }

  unlistRuntime(id: string) {
    this.kv.delete(`runtime/${id}`);
  }

  /** The addresses under this name whose runtimes are owned by someone else: a team's members'.
   * No list to show: only what `canTake` asks. */
  addresses(): string[] {
    return this.kv.list("address/").map(([k]) => k.slice("address/".length));
  }

  /** App runtime `id` is on loan: another place runs it, and may bring it back (moving.ts). */
  lendRuntime(id: string) {
    this.unlistRuntime(id);
    this.kv.put(`lent/${id}`, true);
  }

  /** App runtime `id` is on its way here, one of `most` that the person may have: false when it is one
   * too many. Like one on loan, it may come until it is here, or `returnRuntime` gives it up. */
  expectRuntime(id: string, most?: number): boolean {
    if (most !== undefined && !this.mayHave(id, most)) return false;
    this.kv.put(`lent/${id}`, true);
    return true;
  }

  /** It is here again. */
  returnRuntime(id: string) {
    this.kv.delete(`lent/${id}`);
  }

  isLent(id: string): boolean {
    return !!this.kv.get(`lent/${id}`);
  }

  takeAddress(id: string) {
    this.kv.put(`address/${id}`, true);
  }

  freeAddress(id: string) {
    this.kv.delete(`address/${id}`);
  }

  settings() {
    return Object.fromEntries(this.kv.list("setting/").map(([k, v]) => [k.slice(8), v]));
  }

  /** The person who signs in under this name: the public key (@statewalker/httpeers-person) of the
   * first device that took it, which access lists name them by, also once that device is gone;
   * undefined while nobody took the name. */
  person(): string | undefined {
    return this.kv.get<string>("identity/person");
  }

  /** The same key as an access list and a path rule name it, for a runtime that shares with this
   * name; undefined while nobody took it. */
  principal(): string | undefined {
    const person = this.person();
    return person && principalOf(person);
  }

  /** The devices that open this name, the first added first. */
  devices(): Device[] {
    const kept = this.kv.list("identity/device/").map(([, d]) => d as Device);
    const person = this.person();
    // a name taken before devices were kept has one: the key itself
    if (!kept.length && person && !this.kv.get("identity/devices"))
      return [{ key: person, label: "" }];
    return kept.sort((a, b) => (a.added ?? 0) - (b.added ?? 0));
  }

  #keepDevice(device: Device) {
    // the one device known only by the name's key is written with the first change
    for (const d of this.devices()) this.kv.put(`identity/device/${d.key}`, d);
    this.kv.put(`identity/device/${device.key}`, device);
  }

  /** The person whom the device `key` signs in; undefined when it does not open this name. `signs`:
   * it does so now, calling itself `label`. */
  personOf(key: string, signs?: { label?: unknown }, now = Date.now()): string | undefined {
    const device = this.devices().find((d) => d.key === key);
    if (!device) return undefined;
    if (signs)
      this.#keepDevice({ ...device, label: labelOf(signs.label) || device.label, seen: now });
    return this.person();
  }

  /** The visitors who signed in as this name: what they made is this person's, and what was shared
   * with their key. */
  also(): Also[] {
    return this.kv.list("identity/also/").map(([, a]) => a as Also);
  }

  /** Whether one more visitor may become this person. */
  mayAdd = (name: string): boolean =>
    this.also().some((a) => a.name === name) || this.also().length < MAX_ALSO;

  /** The visitor `also` is this person from now on; false when they were already. */
  addAlso(also: Also): boolean {
    const at = `identity/also/${also.name}`;
    if (this.kv.get(at)) return false;
    this.kv.put(at, also);
    return true;
  }

  /** The passkeys that let a new browser open this name, the first added first. */
  passkeys(): KeptPasskey[] {
    const kept = this.kv.list("identity/passkey/").map(([, p]) => p as KeptPasskey);
    return kept.sort((a, b) => a.added - b.added);
  }

  /** All that opens this name, as the host's list has it (host-keys.ts). */
  hostKeysNow(): HostKey[] {
    return [
      ...this.devices().map(({ key, label, added, seen }) => ({
        ...{ key, kind: "device" as const, label },
        ...(added ? { added } : {}),
        ...(seen ? { used: seen } : {}),
      })),
      ...this.passkeys().map(({ id, label, added, used }) => ({
        ...{ key: id, kind: "passkey" as const, label, added },
        ...(used ? { used } : {}),
      })),
    ];
  }

  /** The browsers' keys that are this person: what access lists may name. */
  keysOnce(): string[] {
    const person = this.person();
    const also = this.also().flatMap(({ key }) => key ?? []);
    return [
      ...new Set([...this.devices().map(({ key }) => key), ...(person ? [person] : []), ...also]),
    ];
  }

  /** Forgets everything of this name: what opens it, its settings, its vault. */
  forget(): void {
    for (const [k] of this.kv.list("")) this.kv.delete(k);
  }

  /** One of them, by its id. */
  passkey(id: string): KeptPasskey | undefined {
    return this.kv.get<KeptPasskey>(`identity/passkey/${id}`);
  }

  addPasskey(passkey: Passkey, label: unknown, now = Date.now()): "added" | "full" {
    const { id, publicKey, algorithm } = passkey;
    if (!this.passkey(id) && this.passkeys().length >= MAX_PASSKEYS) return "full";
    const kept: KeptPasskey = { id, publicKey, algorithm, label: labelOf(label), added: now };
    this.kv.put(`identity/passkey/${id}`, kept);
    return "added";
  }

  removePasskey(id: string) {
    this.kv.delete(`identity/passkey/${id}`);
  }

  /** The passkey `id` let in the browser whose key is `device`, calling itself `label`: it opens the
   * name from now on. Where too many do, the one that was not here for longest leaves: the person may
   * have none of them left. False when the passkey was removed meanwhile. */
  openWithPasskey(id: string, device: string, label: unknown, now = Date.now()): boolean {
    const passkey = this.passkey(id);
    if (!passkey) return false;
    this.kv.put(`identity/passkey/${id}`, { ...passkey, used: now });
    const devices = this.devices();
    if (devices.some((d) => d.key === device)) return true;
    this.#keepDevice({ key: device, label: labelOf(label), added: now });
    const last = (d: Device) => d.seen ?? d.added ?? 0;
    const leaving = devices.sort((a, b) => last(a) - last(b));
    for (const d of leaving.slice(0, Math.max(0, leaving.length + 1 - MAX_DEVICES)))
      this.kv.delete(`identity/device/${d.key}`);
    return true;
  }

  /** Takes the name away from the device `key`. The last one stays while there is no passkey:
   * without either nobody could sign in, nor add another. */
  removeDevice(key: string): "removed" | "last" | "unknown" {
    const devices = this.devices();
    if (!devices.some((d) => d.key === key)) return "unknown";
    if (devices.length === 1 && !this.passkeys().length) return "last";
    // with no device kept, the name's own key would count as one again
    this.kv.put("identity/devices", true);
    this.kv.delete(`identity/device/${key}`);
    return "removed";
  }

  /** A link that adds a device, asked by the device `from`. A new one ends the one before. */
  startLink(from: string, now = Date.now()): { link: string; ticket: string; expires: number } {
    const kept: StoredLink = {
      link: secret(),
      keeper: secret(),
      from,
      expires: now + LINK_MS,
      yes: [],
    };
    this.kv.put("identity/link", kept);
    return { link: kept.link, ticket: kept.keeper, expires: kept.expires };
  }

  /** The device `device` opens `link`: its ticket, for what follows. Another device opening it too
   * ends it for both: one of them is not the person's. */
  openLink(
    link: string,
    device: { key: string; label?: unknown },
    now = Date.now(),
  ): { ticket: string } | "unknown" | "taken" | "full" {
    const kept = this.kv.get<StoredLink>("identity/link");
    if (!kept || kept.link !== link || kept.ended || kept.expires <= now) return "unknown";
    // asked again by the same device: its first answer was lost
    if (kept.mover && kept.device?.key === device.key) return { ticket: kept.mover };
    if (kept.mover) {
      this.kv.put("identity/link", { ...kept, ended: "taken" });
      return "taken";
    }
    const devices = this.devices();
    const mover = secret();
    // it opens the name already (its browser used another one since): nothing is left to confirm
    if (devices.some((d) => d.key === device.key)) {
      this.kv.put("identity/link", { ...kept, mover, ended: "linked" });
      return { ticket: mover };
    }
    if (devices.length >= MAX_DEVICES) return "full";
    this.kv.put("identity/link", {
      ...kept,
      mover,
      code: newCode(),
      device: { key: device.key, label: labelOf(device.label) },
    });
    return { ticket: mover };
  }

  #linkOf(ticket: string): [StoredLink, "keeper" | "mover"] | undefined {
    const kept = this.kv.get<StoredLink>("identity/link");
    if (!kept || !ticket) return undefined;
    if (kept.keeper === ticket) return [kept, "keeper"];
    return kept.mover === ticket ? [kept, "mover"] : undefined;
  }

  /** Where the link stands, for the side that holds `ticket`; undefined for a link this name has no
   * more. */
  linkState(ticket: string, now = Date.now()): LinkState | undefined {
    const found = this.#linkOf(ticket);
    if (!found) return undefined;
    const [kept, side] = found;
    if (kept.ended) return { state: kept.ended };
    if (kept.expires <= now) return { state: "expired" };
    if (!kept.device) return { state: "waiting" };
    const { code, device } = kept;
    return { state: "comparing", code, device, confirmed: kept.yes.includes(side) };
  }

  /** The answer of the side that holds `ticket`. The device is added when both said yes. `approves`:
   * the device the keeper's yes is for, as its key signed it (../edge/devices). */
  answerLink(
    ticket: string,
    yes: boolean,
    approves?: { by: string; device: string },
    now = Date.now(),
  ): LinkState | undefined {
    const found = this.#linkOf(ticket);
    const state = this.linkState(ticket, now);
    if (!found || state?.state !== "comparing") return state;
    const [kept, side] = found;
    const device = kept.device as { key: string; label: string };
    // the keeper's yes is its key's word on this very device, and only while it opens the name
    if (yes && side === "keeper" && (approves?.device !== device.key || approves.by !== kept.from))
      return state;
    if (!yes || !this.devices().some((d) => d.key === kept.from)) {
      this.kv.put("identity/link", { ...kept, ended: "declined" });
      return { state: "declined" };
    }
    const answered = [...new Set([...kept.yes, side])];
    const linked = answered.length === 2;
    if (linked) this.#keepDevice({ ...device, added: now });
    this.kv.put("identity/link", {
      ...kept,
      yes: answered,
      ...(linked ? { ended: "linked" } : {}),
    });
    return this.linkState(ticket, now);
  }

  /** In the object named after a key: the name whose person it is (./edge/person-keys). */
  keyOf(): string | undefined {
    return this.kv.get<string>("identity/key-of");
  }

  /** Whether the key has a name here. */
  isNamed = (): boolean => this.keyOf() !== undefined;

  /** Keeps `name` as that name, unless there is one; answers with the one it has. */
  keepKeyOf(name: string): string {
    const kept = this.keyOf();
    if (kept === undefined) this.kv.put("identity/key-of", name);
    return kept ?? name;
  }

  // In the object named `PEOPLE`: the people of the host (people.ts).
  hostIsEmpty = () => this.#host.isEmpty();
  hostMayClaim = (name: string, person: string) => this.#host.mayClaim(name, person);
  hostClaim = (name: string, person: string) => this.#host.claim(name, person);
  hostMayEnter = (person: string, network: string) => this.#host.mayEnter(person, network);
  hostEnter = (person: string, own: string) => this.#host.enter(person, own);
  /** With code of their own; with `folders`, with the folders of the host's machine. */
  hostTrusts = (name: string, folders?: boolean) =>
    folders ? this.#host.keeps(name) : this.#host.trusts(name);
  hostIsKept = () => this.#host.isKept();
  hostGone = (name: string) => this.#host.gone(name);
  hostStanding = (name: string) => this.#host.standing(name);
  hostJoin = (person: string, into: string) => this.#host.join(person, into);
  hostSeen = (name: string) => this.#host.seen(name);
  hostMayJoin = (name: string, id: string, made: number) => this.#host.mayJoin(name, id, made);
  hostAddOwn = (own: string, into: string) => this.#host.addOwn(own, into);
  hostJoined = (name: string, invite: Joining) => this.#host.joined(name, invite);
  // and its applications (applications.ts)
  hostApplication = (runtime: string, facts: ApplicationFacts) => ({
    ...this.#applications.tell(runtime, facts),
    owner: this.#host.nameOf(facts.owner),
  });
  hostRenameApplication = (runtime: string, name: string) =>
    this.#applications.rename(runtime, name);
  hostForgetApplication = (runtime: string) => this.#applications.forget(runtime);
  hostApplications = (names: string[], who?: string[]) =>
    this.#applications
      .of(names, who)
      .map((its) => ({ ...its, owner: this.#host.nameOf(its.owner) }));
  hostUnknownApplications = (runtimes: string[]) => this.#applications.unknown(runtimes);
  hostLimits = (name: string, open: boolean) => this.#host.limits(name, open);
  /** Counts what an application used, and answers what its owner has left: undefined without a limit. */
  hostUse = (runtime: string, bytes: number, counts: Counts, open: boolean) => {
    const owner = this.#applications.use(runtime, bytes, counts);
    if (owner === undefined) return undefined;
    const { storage } = this.#host.limits(owner, open);
    return storage === undefined
      ? undefined
      : storage - this.#applications.held(this.#host.namesOf(owner));
  };
  /** The bytes that `owner` may still bring; undefined without a limit. */
  hostRoom = (owner: string, open: boolean): number | undefined => {
    const { storage } = this.#host.limits(owner, open);
    return storage === undefined
      ? undefined
      : Math.max(0, storage - this.#applications.held(this.#host.namesOf(owner)));
  };
  hostUsed = (month: string, owners: string[], name: string, open: boolean): MonthOfUse => {
    const { storage: limit } = this.#host.limits(name, open);
    return {
      ...this.#applications.usedIn(month, owners),
      bytes: this.#applications.held(owners),
      ...(limit === undefined ? {} : { limit }),
    };
  };
  hostInviteOf = (id: string) => this.#host.inviteOf(id);
  /** What the keeper `by` asks, and who is here then, with what they have. */
  hostAct = (by: string, act: KeeperAct) => {
    const done = this.#host.act(by, act);
    if (typeof done === "string") return done;
    if (act.do === "clean-nightly") this.#nightly();
    const owners = this.#applications.byOwner();
    const keys = this.#keys.byPerson();
    return {
      ...done,
      limits: this.#host.limitsNow(this.host.env?.AUTH_OPEN === "1"),
      people: done.people.map((person) => {
        const its = this.#host.namesOf(person.name).flatMap((n) => owners.get(n) ?? []);
        return {
          ...person,
          applications: its.reduce((n, o) => n + o.applications, 0),
          bytes: its.reduce((n, o) => n + o.bytes, 0),
          used: Math.max(person.seen ?? person.added, ...its.map((o) => o.used)),
          keys: keys.get(person.name) ?? [],
        };
      }),
    };
  };
  // and what a keeper deletes (keeping.ts)
  hostKeys = (name: string, keys: HostKey[]) => this.#keys.tell(name, keys);
  hostFind = (search: string, from: number) => this.#applications.search(search, from);
  /** Everybody who owns an application here. */
  hostOwners = () => [...this.#applications.byOwner().keys()];
  hostRuntimeOf = (id: string) => this.#applications.runtimeOf(id);
  hostMayForget = (name: string) => this.#host.mayForget(name);
  hostGoing = (name: string) => this.#host.going(name);
  hostOwned = (name: string) => {
    const names = this.#host.namesOf(name);
    return {
      names,
      runtimes: this.#applications.ownedBy(names),
      shared: this.#applications.sharedWith(names),
    };
  };
  hostForget = (name: string) => {
    for (const each of this.#host.namesOf(name)) this.#keys.tell(each, []);
    this.#host.forget(name);
  };
  hostIdle = (before: number): Idle[] => {
    const owners = this.#applications.byOwner();
    const keys = this.#keys.byPerson();
    const hasPasskey = (name: string) => !!keys.get(name)?.some((k) => k.kind === "passkey");
    // who shares with somebody known: what those two work on is not only a visitor's
    const shares = new Set(
      this.#applications
        .members()
        .flatMap(({ owner, who, name }) =>
          this.#host.trusts(who) || hasPasskey(name) ? [owner] : [],
        ),
    );
    return this.#host.visitors().flatMap(({ name, seen }) => {
      const its = owners.get(name);
      const used = Math.max(seen, its?.used ?? 0);
      return used >= before || hasPasskey(name) || shares.has(name)
        ? []
        : [{ name, used, applications: its?.applications ?? 0, bytes: its?.bytes ?? 0 }];
    });
  };

  /** The next clean-up, at three in the night (UTC), where a keeper asked for it. */
  #nightly(now = Date.now()) {
    if (!this.#host.cleanAfter) return this.host.alarms?.delete();
    const at = new Date(now);
    at.setUTCHours(3, 0, 0, 0);
    if (at.getTime() <= now) at.setUTCDate(at.getUTCDate() + 1);
    this.host.alarms?.set(at.getTime());
  }

  /** The host's alarm: the clean-up of the night. */
  async alarm(): Promise<void> {
    const days = this.#host.cleanAfter;
    const { env } = this.host;
    if (!days || !env) return;
    this.#nightly();
    const gone = await cleanUp(env, days);
    if (gone.length) console.info(`The clean-up removed ${gone.length} visitors`);
  }

  /** Gives this name to whoever has `key`, once per `invite`. A name already taken stays with its
   * person, unless the invite recovers it: then `key` opens it in place of every device and passkey
   * before, and its person stays who access lists name. One that reassigns it makes `key` its person.
   * Asking again (the first answer was lost) changes nothing, and uses the invite up for anybody
   * else. `held` (./edge/person-keys): `key` cannot be this name's person (`key`), or this name's
   * first key is another name's (`person`), which a recovery then replaces. "stale": the name needs
   * a key that is nobody's, and the invite waits for it. */
  enroll(
    key: string,
    invite: { id: string; expires: number; recover: boolean; reassign?: boolean },
    label?: unknown,
    held: { key?: boolean; person?: boolean } = {},
    now = Date.now(),
  ): "enrolled" | "used" | "taken" | "stale" {
    const known = this.person();
    const spent = this.kv.get(`identity/spent/${invite.id}`) !== undefined;
    if (this.personOf(key) !== undefined && (spent || !invite.recover)) {
      this.spend(invite.id, invite.expires, now);
      return "enrolled";
    }
    if (spent) return "used";
    if (known !== undefined && !invite.recover) return "taken";
    const anew = known === undefined || !!invite.reassign || !!held.person;
    if (anew && (held.key || key === known)) return "stale";
    this.spend(invite.id, invite.expires, now);
    for (const [k] of this.kv.list("identity/device/")) this.kv.delete(k);
    for (const [k] of this.kv.list("identity/passkey/")) this.kv.delete(k);
    this.kv.delete("identity/link");
    if (anew) {
      this.kv.put("identity/person", key);
      // what was shared with the person before is not this one's; the applications go with the name
      for (const { name } of this.also()) this.kv.put(`identity/also/${name}`, { name });
    }
    this.kv.put(`identity/device/${key}`, { key, label: labelOf(label), added: now, seen: now });
    return "enrolled";
  }

  /** Whether `id` (a sign-in's challenge, an invite) is used here for the first time; it is
   * remembered until it expires, when nothing accepts it any more. */
  spend(id: string, expires: number, now = Date.now()): boolean {
    for (const [k, until] of this.kv.list("identity/spent/"))
      if (Number(until) <= now) this.kv.delete(k);
    if (this.kv.get(`identity/spent/${id}`) !== undefined) return false;
    this.kv.put(`identity/spent/${id}`, expires);
    return true;
  }

  vaultHeader() {
    return this.kv.get("vault/header");
  }

  vaultCreate(header: unknown) {
    if (this.kv.get("vault/header")) throw new Error("The vault exists");
    this.kv.put("vault/header", header);
  }

  vaultPut(key: string, sealed: unknown) {
    if (!this.kv.get("vault/header")) throw new Error("No vault");
    this.kv.put(`vault/entry/${key}`, sealed);
  }

  vaultDelete(key: string) {
    this.kv.delete(`vault/entry/${key}`);
  }

  vaultGet(key: string) {
    return this.kv.get(`vault/entry/${key}`);
  }

  vaultKeys() {
    return this.kv.list("vault/entry/").map(([k]) => k.slice(12));
  }

  /** Everything stored, as the host's disk holds it. */
  dump() {
    return Object.fromEntries(this.kv.list());
  }
}
