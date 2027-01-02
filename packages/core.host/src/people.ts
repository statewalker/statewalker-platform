// The people of a host, kept in one profile object of its own (`PEOPLE`): who has a name here, who
// keeps the host, whom a keeper has blocked, and the invites that keepers made. What opens a name
// stays in that name's own profile (profile-cell.ts); nobody's workspaces are known here.
//
// A host that `init` made (`AUTH_SETUP`) takes its first visitor as its keeper (`claim`). Its list
// is then whole: a name that is not on it has no profile, and none is made by asking for it. On a
// host that had people before this list, each comes on it with their next sign-in.

// On an open host (`AUTH_OPEN`) whoever comes gets a name that is made here, for the key of their
// browser (`enter`). Such a visitor is not trusted: their code does not run on the host until a
// keeper says so. Everybody else was brought in by somebody, so they are.

import type { Kv } from "@statewalker/core.sdk";
import { KEY_PREFIX } from "@statewalker/core.sdk/access";
import { SESSION_TTL } from "@statewalker/core.sdk/access/tokens";
import { newName } from "./visitor-names.js";

/** The name of the profile object that holds the list: no person's, which have no colon. */
export const PEOPLE = "host:people";

/** Somebody with a name on the host. */
export interface HostPerson {
  name: string;
  /** Invites others and blocks them (./edge/people). */
  keeper?: boolean;
  /** When they came on the list, and when they last signed in (ms since the epoch). */
  added: number;
  seen?: number;
  /** They came by themselves, and no keeper trusts them yet. */
  visitor?: true;
  /** Since when they may not come in. */
  blocked?: number;
  /** A visitor who signed in as somebody: that name. Their own opens nothing any more, and nobody
   * gets it. What they made and were given is that person's (`join`). */
  joined?: string;
}

/** An invite a keeper made, without what opens it. */
export interface HostInvite {
  id: string;
  name: string;
  by: string;
  expires: number;
  /** It makes a keeper of who takes it. */
  keeper?: boolean;
  /** It lets somebody who lost their key back into their name. */
  recover?: boolean;
}

export interface HostPeople {
  people: HostPerson[];
  invites: HostInvite[];
  /** Visitors who were not here for so many days are removed every night. */
  cleanAfter?: number;
  /** What visitors and everybody else but the keepers may have. */
  limits?: HostLimits;
}

/** What a keeper does. */
export type KeeperAct =
  | { do: "list" }
  | { do: "invite"; invite: Omit<HostInvite, "by"> }
  | { do: "cancel"; id: string }
  | { do: "keeper" | "block"; name: string; yes: boolean }
  | { do: "trust"; name: string }
  | { do: "limits"; limits: HostLimits }
  | { do: "clean-nightly"; days: number | undefined };

/** What an invite of the host says of who takes it. */
export interface Joining {
  id: string;
  expires: number;
  keeper: boolean;
  /** The name went to somebody else: what its person before was goes with them. */
  anew: boolean;
}

interface Claim {
  name: string;
  person: string;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How many new visitors a host takes from one network in an hour, and in all in a day. */
export const VISITORS = { network: 10, all: 500 };

/** What somebody may have on the host; absent: no limit. */
export interface Limits {
  applications?: number;
  /** Bytes, of all their applications together. */
  storage?: number;
}
export type HostLimits = Partial<Record<"visitor" | "person", Limits>>;
/** `given` as limits, or undefined when it is none: whole numbers that are not negative. */
export function checkedLimits(given: unknown): HostLimits | undefined {
  const plain = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  const only = (v: Record<string, unknown>, ...names: string[]) =>
    Object.keys(v).every((k) => names.includes(k));
  const count = (v: unknown) => v === undefined || (Number.isSafeInteger(v) && Number(v) >= 0);
  if (!plain(given) || !only(given, "visitor", "person")) return undefined;
  for (const limits of Object.values(given))
    if (!plain(limits) || !only(limits, "applications", "storage")) return undefined;
    else if (!count(limits.applications) || !count(limits.storage)) return undefined;
  return given as HostLimits;
}

const MB = 1024 * 1024;
/** Those of an open host, until a keeper sets others. */
export const LIMITS = {
  visitor: { applications: 3, storage: 200 * MB },
  person: { applications: 20, storage: 2048 * MB },
} satisfies HostLimits;

const GONE = "people/gone/";
const DELETED = "people/deleted/";
/** The longest an invite works, in days. */
export const MAX_INVITE_DAYS = 30;
const CLEAN_AFTER = "people/clean-after";

export class People {
  constructor(private readonly kv: Kv) {}

  #person(name: string): HostPerson | undefined {
    return this.kv.get<HostPerson>(`people/person/${name}`);
  }

  /** Who `name` is now: a visitor who signed in as somebody is that person. */
  #now = (name: string) => this.#person(name)?.joined ?? name;

  #keep(person: HostPerson) {
    this.kv.put(`people/person/${person.name}`, person);
  }

  #all(): HostPerson[] {
    return this.kv.list("people/person/").map(([, p]) => p as HostPerson);
  }

  /** The invites that still work; those that ended by themselves are forgotten. */
  #invites(now: number): HostInvite[] {
    const all = this.kv.list("people/invite/").map(([, i]) => i as HostInvite);
    for (const i of all) if (i.expires <= now) this.kv.delete(`people/invite/${i.id}`);
    return all.filter((i) => i.expires > now);
  }

  /** Ends the invites `which`, for as long as somebody may hold their links. */
  #end(which: (invite: HostInvite) => boolean, now: number) {
    for (const [k, until] of this.kv.list("people/ended/"))
      if (Number(until) <= now) this.kv.delete(k);
    for (const invite of this.#invites(now).filter(which)) {
      this.kv.put(`people/ended/${invite.id}`, invite.expires);
      this.kv.delete(`people/invite/${invite.id}`);
    }
  }

  /** Whether nobody has come yet. A first visitor who was cut off before they signed in has not:
   * they may go on, and nobody else may take their place (`claim`). */
  isEmpty(): boolean {
    const claim = this.kv.get<Claim>("people/claim");
    return this.#all().every((p) => p.name === claim?.name && !p.seen);
  }

  /** Whether `person` may be the first visitor, as `name`: nobody was here, or it was them (the
   * answer was lost). */
  mayClaim(name: string, person: string): boolean {
    const claim = this.kv.get<Claim>("people/claim");
    return claim ? claim.name === name && claim.person === person : this.isEmpty();
  }

  /** Makes the first visitor the host's keeper; false when they may not (`mayClaim`). */
  claim(name: string, person: string, now = Date.now()): boolean {
    if (!this.mayClaim(name, person)) return false;
    // again: what an end in the middle left out is made now
    if (this.kv.get("people/claim") && this.#person(name)) return true;
    this.kv.put("people/claim", { name, person } satisfies Claim);
    this.#keep({ name, keeper: true, added: now });
    return true;
  }

  /** Whether the key `person` may enter from `network` (../visitor-address `networkOf`): the name it
   * has already, or true, which counts as a new visitor from there; false when too many came. */
  mayEnter(person: string, network: string, now = Date.now()): string | boolean {
    const name = this.kv.get<string>(`people/visitor/${person}`);
    if (name) return name;
    let all = 0;
    for (const [k, v] of this.kv.list("people/came/")) {
      const since = (v as number[]).filter((at) => at > now - DAY);
      if (since.length) this.kv.put(k, since);
      else this.kv.delete(k);
      all += since.length;
    }
    const came = this.kv.get<number[]>(`people/came/${network}`) ?? [];
    if (all >= VISITORS.all) return false;
    if (came.filter((at) => at > now - HOUR).length >= VISITORS.network) return false;
    this.kv.put(`people/came/${network}`, [...came, now]);
    return true;
  }

  /** Whether nobody has `name`, nor is invited to it. */
  #isFree(name: string, now: number): boolean {
    if (this.gone(name, now)) return false;
    return !this.#person(name) && !this.#invites(now).some((i) => i.name === name);
  }

  /** Takes the key `person` in as a visitor: the name it has from now on, `own` (visitor-names.ts
   * `ownNameOf`) unless it is somebody's. */
  enter(person: string, own: string, now = Date.now()): string {
    const kept = this.kv.get<string>(`people/visitor/${person}`);
    if (kept) return kept;
    let name = own;
    while (!this.#isFree(name, now)) name = newName();
    this.kv.put(`people/visitor/${person}`, name);
    this.#keep({ name, visitor: true, added: now });
    return name;
  }

  /** Whether code of `who`'s own runs on the host: a name, or the key of a person as the access
   * lists hold it (`key:…`). */
  trusts(who: string): boolean {
    const name = who.startsWith(KEY_PREFIX)
      ? this.kv.get<string>(`people/visitor/${who.slice(KEY_PREFIX.length)}`)
      : who;
    if (name === undefined) return true;
    return !this.gone(name) && !this.#person(this.#now(name))?.visitor;
  }

  /** What `name` may have here. A keeper of the host has no limit, nor has anybody where people come
   * by invite only, unless a keeper set one. `open`: whether anybody may come. */
  limits(name: string, open: boolean): Limits {
    if (this.gone(name)) return { applications: 0, storage: 0 };
    const person = this.#person(this.#now(name));
    if (person?.keeper && !person.blocked) return {};
    return this.limitsNow(open)[person?.visitor ? "visitor" : "person"];
  }

  /** What a keeper set; else the host's own, where anybody may come. */
  limitsNow(open: boolean): Required<HostLimits> {
    const set = this.kv.get<HostLimits>("people/limits");
    return {
      visitor: set?.visitor ?? LIMITS.visitor,
      person: set?.person ?? (open ? LIMITS.person : {}),
    };
  }

  /** The names whose applications are `name`'s: theirs, and the visitors' who signed in as them. */
  namesOf(name: string): string[] {
    const now = this.#now(name);
    return [now, ...this.#all().flatMap((p) => (p.joined === now ? [p.name] : []))];
  }

  /** What others see `name` as. */
  nameOf = (name: string): string => this.#now(name);

  /** The visitor of the key `person` signed in as `into`: their name, which is `into`'s from now on;
   * undefined when the key is no visitor's, or theirs is not to be had: they keep the host, are
   * blocked, are somebody else's, or others are theirs. */
  join(person: string, into: string): string | undefined {
    const name = this.kv.get<string>(`people/visitor/${person}`);
    const visitor = name === undefined ? undefined : this.#person(name);
    if (!visitor || visitor.name === into) return undefined;
    if (visitor.joined) return visitor.joined === into ? visitor.name : undefined;
    if (visitor.keeper || visitor.blocked || this.#person(into)?.joined) return undefined;
    if (this.#all().some((p) => p.joined === visitor.name)) return undefined;
    this.#keep({ ...visitor, joined: into });
    return visitor.name;
  }

  /** `own`, the name of a key that signs in as `into`, is `into`'s too: what the browser made under it
   * before it came here. False when it is somebody else's. */
  addOwn(own: string, into: string, now = Date.now()): boolean {
    const its = this.#person(own);
    if (its) return its.joined === into;
    const to = this.#person(into);
    if (!to || to.joined || !this.#isFree(own, now)) return false;
    this.#keep({ name: own, visitor: true, added: now, joined: into });
    return true;
  }

  /** Whether `name` keeps the host now. Not the name of a visitor who is a keeper now: what they
   * made before anybody knew them opens no folder of the machine. */
  keeps(name: string): boolean {
    const person = this.#person(name);
    return !!person?.keeper && !person.blocked;
  }

  /** Whether the host has a keeper: one in a browser tab, or of a single person, has none. */
  isKept(): boolean {
    return this.#all().some((p) => p.keeper);
  }

  /** What `name` is here: "unknown" only where the list is whole, and for the name of a visitor who
   * is somebody else now. */
  standing(name: string): "ok" | "blocked" | "unknown" {
    const person = this.#person(name);
    if (person?.blocked || this.#person(this.#now(name))?.blocked) return "blocked";
    if (person?.joined) return "unknown";
    return person || !this.kv.get("people/claim") ? "ok" : "unknown";
  }

  /** `name` signs in now: who they are here; undefined when they may not. */
  seen(name: string, now = Date.now()): HostPerson | undefined {
    const person = { ...(this.#person(name) ?? { name, added: now }), seen: now };
    if (person.blocked || person.joined) return undefined;
    this.#keep(person);
    return person;
  }

  /** Whether the invite `id`, made at `made`, may be taken for `name`: not one that was ended, nor one
   * from before the name was deleted, used or not, and none for who is blocked: only a keeper lets
   * them in again. */
  mayJoin(name: string, id: string, made: number): boolean {
    if (made <= (this.kv.get<number>(`${DELETED}${name}`) ?? -1)) return false;
    if (this.kv.get(`people/ended/${id}`) !== undefined && !this.kv.get(`people/taken/${id}`))
      return false;
    const person = this.#person(name);
    return !person?.blocked && !person?.joined;
  }

  /** `name` took an invite. What it gives beside the name, it gives once. */
  joined(name: string, { id, expires, keeper, anew }: Joining, now = Date.now()) {
    for (const [k, until] of this.kv.list("people/taken/"))
      if (Number(until) <= now) this.kv.delete(k);
    if (this.kv.get(`people/taken/${id}`) !== undefined) return;
    this.kv.put(`people/taken/${id}`, expires);
    this.#end((i) => i.name === name, now); // the one taken, and any other to the name
    const before = this.#person(name);
    // blocked meanwhile, they stay so; a first visitor who never got in leaves nothing of theirs
    const known = before?.blocked || (before?.seen && !anew) ? before : undefined;
    const { visitor, ...its } = known ?? ({ name, added: now } as HostPerson);
    this.#keep({ ...its, ...(keeper ? { keeper } : visitor && { visitor }) });
  }

  get cleanAfter(): number | undefined {
    return this.kv.get<number>(CLEAN_AFTER);
  }

  /** Whether `name` keeps the host now, or may be deleted: not its only keeper, nor a name that is
   * somebody else's now. */
  mayForget(name: string): "yes" | "unknown" | "last" {
    const person = this.#person(name);
    if (!person || person.joined) return "unknown";
    const others = this.#all().some((p) => p.keeper && !p.blocked && p.name !== name);
    return person.keeper && !person.blocked && !others ? "last" : "yes";
  }

  /** `name`, and the visitors who signed in as them, are nobody's any more: the invites they made
   * end, and their keys come as new ones. */
  forget(name: string, now = Date.now()): void {
    if (this.mayForget(name) !== "yes") return;
    const names = this.namesOf(name);
    this.#end((i) => names.includes(i.by) || names.includes(i.name), now);
    for (const [k, of] of this.kv.list("people/visitor/"))
      if (names.includes(String(of))) this.kv.delete(k);
    this.going(name, now);
    for (const each of names) this.kv.delete(`people/person/${each}`);
  }

  /** `name` is being deleted: from now on a token they still have makes nothing new (`gone`), and no
   * invite from before brings them back, nor their having been the host's first visitor. */
  going(name: string, now = Date.now()): void {
    for (const [k, until] of this.kv.list(GONE)) if (Number(until) <= now) this.kv.delete(k);
    for (const [k, at] of this.kv.list(DELETED))
      if (Number(at) + MAX_INVITE_DAYS * DAY <= now) this.kv.delete(k);
    const names = this.namesOf(name);
    for (const each of names) {
      this.kv.put(`${GONE}${each}`, now + SESSION_TTL);
      this.kv.put(`${DELETED}${each}`, now);
    }
    // kept, for it says that the list is whole; nobody's from now on
    const claim = this.kv.get<Claim>("people/claim");
    if (claim && names.includes(claim.name))
      this.kv.put("people/claim", { name: "", person: "" } satisfies Claim);
  }

  /** Whether `name` was deleted so lately that a token of theirs may still hold: until it ends it
   * makes nothing, runs nothing, and nobody else gets the name. */
  gone(name: string, now = Date.now()): boolean {
    return (this.kv.get<number>(`${GONE}${name}`) ?? 0) > now;
  }

  /** The visitors whom no keeper trusts and who are nobody else, with when they signed in last. */
  visitors(): { name: string; seen: number }[] {
    return this.#all()
      .filter((p) => p.visitor && !p.keeper && !p.joined)
      .map(({ name, seen, added }) => ({ name, seen: seen ?? added }));
  }

  /** An invite a keeper made that waits; undefined for any other. */
  inviteOf(id: string, now = Date.now()): HostInvite | undefined {
    return this.#invites(now).find((i) => i.id === id);
  }

  /** Does what the keeper `by` asks, and answers with who is here then. "last": nobody would keep
   * the host. */
  act(by: string, act: KeeperAct, now = Date.now()): HostPeople | "forbidden" | "unknown" | "last" {
    const keepers = this.#all().filter((p) => p.keeper && !p.blocked);
    if (!keepers.some((p) => p.name === by)) return "forbidden";
    if (act.do === "invite") {
      if (this.#person(act.invite.name)?.joined) return "unknown";
      // a new link to a name takes the place of the one before
      this.#end((i) => i.name === act.invite.name, now);
      this.kv.put(`people/invite/${act.invite.id}`, { ...act.invite, by });
    } else if (act.do === "cancel") this.#end((i) => i.id === act.id, now);
    else if (act.do === "limits") this.kv.put("people/limits", act.limits);
    else if (act.do === "clean-nightly")
      if (act.days === undefined) this.kv.delete(CLEAN_AFTER);
      else this.kv.put(CLEAN_AFTER, act.days);
    else if (act.do !== "list") {
      const person = this.#person(act.name);
      if (!person || person.joined) return "unknown";
      const leaves = act.do === "keeper" ? !act.yes : act.do === "block" && act.yes;
      if (leaves && keepers.length === 1 && keepers[0]?.name === act.name) return "last";
      const { keeper, blocked, visitor, ...known } = person;
      // a keeper is trusted
      const trusted = act.do === "trust" || (act.do === "keeper" && act.yes);
      const rest = { ...known, ...(visitor && !trusted && { visitor }) };
      // the links they made would bring them back
      if (leaves) this.#end((i) => i.by === act.name, now);
      if (act.do === "trust")
        this.#keep({ ...rest, ...(keeper && { keeper }), ...(blocked && { blocked }) });
      else if (act.do === "keeper")
        this.#keep({
          ...rest,
          ...(blocked ? { blocked } : {}),
          ...(act.yes ? { keeper: true } : {}),
        });
      else {
        // somebody let in again is no keeper until one says so
        this.#keep({ ...rest, ...(act.yes ? { blocked: now } : {}) });
        if (act.yes) this.#end((i) => i.name === act.name, now);
      }
    }
    return {
      people: this.#all()
        .filter((p) => !p.joined)
        .sort((a, b) => a.name.localeCompare(b.name)),
      invites: this.#invites(now).sort((a, b) => a.expires - b.expires),
      ...(this.cleanAfter ? { cleanAfter: this.cleanAfter } : {}),
    };
  }
}
