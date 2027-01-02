// The people of a host, kept in one profile object of its own (`PEOPLE`): who has a name here, who
// keeps the host, whom a keeper has blocked, and the invites that keepers made. What opens a name
// stays in that name's own profile (profile-cell.ts); nobody's workspaces are known here.
//
// A host that `init` made (`AUTH_SETUP`) takes its first visitor as its keeper (`claim`). Its list
// is then whole: a name that is not on it has no profile, and none is made by asking for it. On a
// host that had people before this list, each comes on it with their next sign-in.

import type { Kv } from "@statewalker/core.sdk";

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
  /** Since when they may not come in. */
  blocked?: number;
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
}

/** What a keeper does. */
export type KeeperAct =
  | { do: "list" }
  | { do: "invite"; invite: Omit<HostInvite, "by"> }
  | { do: "cancel"; id: string }
  | { do: "keeper" | "block"; name: string; yes: boolean };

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

export class People {
  constructor(private readonly kv: Kv) {}

  #person(name: string): HostPerson | undefined {
    return this.kv.get<HostPerson>(`people/person/${name}`);
  }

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

  /** What `name` is here: "unknown" only where the list is whole. */
  standing(name: string): "ok" | "blocked" | "unknown" {
    const person = this.#person(name);
    if (person?.blocked) return "blocked";
    return person || !this.kv.get("people/claim") ? "ok" : "unknown";
  }

  /** `name` signs in now: who they are here; undefined when they may not. */
  seen(name: string, now = Date.now()): HostPerson | undefined {
    const person = { ...(this.#person(name) ?? { name, added: now }), seen: now };
    if (person.blocked) return undefined;
    this.#keep(person);
    return person;
  }

  /** Whether the invite `id` may be taken for `name`: not one that was ended, and none for who is
   * blocked: only a keeper lets them in again. */
  mayJoin(name: string, id: string): boolean {
    if (this.kv.get(`people/ended/${id}`) !== undefined && !this.kv.get(`people/taken/${id}`))
      return false;
    return !this.#person(name)?.blocked;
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
    this.#keep({ ...(known ?? { name, added: now }), ...(keeper ? { keeper } : {}) });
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
      // a new link to a name takes the place of the one before
      this.#end((i) => i.name === act.invite.name, now);
      this.kv.put(`people/invite/${act.invite.id}`, { ...act.invite, by });
    } else if (act.do === "cancel") this.#end((i) => i.id === act.id, now);
    else if (act.do !== "list") {
      const person = this.#person(act.name);
      if (!person) return "unknown";
      const leaves = act.do === "block" ? act.yes : !act.yes;
      if (leaves && keepers.length === 1 && keepers[0]?.name === act.name) return "last";
      const { keeper, blocked, ...rest } = person;
      // the links they made would bring them back
      if (leaves) this.#end((i) => i.by === act.name, now);
      if (act.do === "keeper")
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
      people: this.#all().sort((a, b) => a.name.localeCompare(b.name)),
      invites: this.#invites(now).sort((a, b) => a.expires - b.expires),
    };
  }
}
