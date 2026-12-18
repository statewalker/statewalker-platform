// PROTOTYPE: the user's profile, one Durable Object per user: settings and the vault.
//
// Sources: system.profile (device-local Web Storage + vault: fragments/system.profile/src/
// {index,secrets,key-store}.ts), system.settings (settings/<fragment-id>), workspace.core
// Settings/Secrets (clear-text JSON files: packages/workspace.core/src/public/types/
// {settings,secrets}.ts), kernel-legacy.core AppRuntimeHost.profile.getSetting.
//
// Decision tested (docs/platform-notes.md §4): the profile lives on the server, but the vault is opaque to it.
// It stores a header (salt, wrapped data key) and sealed values; the client unlocks
// (core.page.browser). So nothing here can read a secret, before or after eviction.

import type { Kv } from "@statewalker/core.kernel";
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
