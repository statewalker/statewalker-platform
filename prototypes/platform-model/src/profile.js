// PROTOTYPE: the user's profile, one Durable Object per user: settings and the vault.
//
// Sources: system.profile (device-local Web Storage + vault: fragments/system.profile/src/
// {index,secrets,key-store}.ts), system.settings (settings/<fragment-id>), workspace.core
// Settings/Secrets (clear-text JSON files: packages/workspace.core/src/public/types/
// {settings,secrets}.ts), kernel.core AppRuntimeHost.profile.getSetting.
//
// Decision tested (NOTES.md §4): the profile lives on the server, but the vault is opaque to it.
// It stores a header (salt, wrapped data key) and sealed values; the client unlocks
// (src/vault-client.js). So nothing here can read a secret, before or after eviction.

export class ProfileCell {
  constructor(kv) {
    this.kv = kv;
  }

  getSetting(key) {
    return this.kv.get(`setting/${key}`);
  }

  setSetting(key, value) {
    if (value === undefined) this.kv.delete(`setting/${key}`);
    else this.kv.put(`setting/${key}`, value);
  }

  settings() {
    return Object.fromEntries(this.kv.list("setting/").map(([k, v]) => [k.slice(8), v]));
  }

  vaultHeader() {
    return this.kv.get("vault/header");
  }

  vaultCreate(header) {
    if (this.kv.get("vault/header")) throw new Error("The vault exists");
    this.kv.put("vault/header", header);
  }

  vaultPut(key, sealed) {
    if (!this.kv.get("vault/header")) throw new Error("No vault");
    this.kv.put(`vault/entry/${key}`, sealed);
  }

  vaultGet(key) {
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
