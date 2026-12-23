// PROTOTYPE: the user's profile, one Durable Object per user: settings, the
// vault, and the public key of the person who signs in under this name.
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
import { principalOf } from "@statewalker/core.sdk/access/sign-in";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { sqlKv } from "./kv.js";

export class ProfileCell {
  readonly kv: Kv;

  constructor(storage: DoSqlStorage) {
    this.kv = sqlKv(storage.sql);
  }

  getSetting(key: string) {
    return this.kv.get(`setting/${key}`);
  }

  setSetting(key: string, value: unknown) {
    if (value == null) this.kv.delete(`setting/${key}`);
    else this.kv.put(`setting/${key}`, value);
  }

  /** The runtimes this user (or team) may reach: theirs, and those shared with them
   * (statewalker/statewalker-root#834, host.json). An index only: each runtime decides again. */
  runtimes(): string[] {
    return this.kv.list("runtime/").map(([k]) => k.slice("runtime/".length));
  }

  listRuntime(id: string) {
    this.kv.put(`runtime/${id}`, true);
  }

  unlistRuntime(id: string) {
    this.kv.delete(`runtime/${id}`);
  }

  settings() {
    return Object.fromEntries(this.kv.list("setting/").map(([k, v]) => [k.slice(8), v]));
  }

  /** The person who signs in under this name: their public key (@statewalker/httpeers-person);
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

  /** Gives this name to `person`, once per `invite`. A name already taken stays with its person,
   * unless the invite recovers it: then the new key replaces the old one. The same person asking
   * again (the first answer was lost) keeps it, and uses the invite up for anybody else. */
  enroll(
    person: string,
    invite: { id: string; expires: number; recover: boolean },
    now = Date.now(),
  ): "enrolled" | "used" | "taken" {
    const known = this.person();
    if (known === person) {
      this.spend(invite.id, invite.expires, now);
      return "enrolled";
    }
    if (this.kv.get(`identity/spent/${invite.id}`) !== undefined) return "used";
    if (known !== undefined && !invite.recover) return "taken";
    this.spend(invite.id, invite.expires, now);
    this.kv.put("identity/person", person);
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
