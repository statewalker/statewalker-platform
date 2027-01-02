// The keys that open names on a host, in an SQL table of the object of its people: what a keeper
// searches, and what tells an anonymous visitor from somebody who can come back. An index: each
// name's own profile decides what opens it (profile-cell.ts), and is told here at every sign-in and
// change (./edge).

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";

/** A key that opens a name: a browser's, or a passkey. */
export interface HostKey {
  /** The browser's public key, or the passkey's id. */
  key: string;
  kind: "device" | "passkey";
  /** What the browser calls itself. */
  label: string;
  added?: number;
  used?: number;
}

export class HostKeys {
  readonly #sql: DoSqlStorage["sql"];
  #made = false;

  constructor(sql: DoSqlStorage["sql"]) {
    this.#sql = sql;
  }

  #all(query: string, ...values: unknown[]): Record<string, unknown>[] {
    if (!this.#made) {
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS keys (
        key TEXT PRIMARY KEY, person TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
        added INTEGER, used INTEGER)`);
      this.#sql.exec("CREATE INDEX IF NOT EXISTS keys_person ON keys (person)");
      this.#made = true;
    }
    return this.#sql.exec(query, ...values).toArray();
  }

  /** What opens `person` now: these keys, and no other. */
  tell(person: string, keys: HostKey[]): void {
    this.#all("DELETE FROM keys WHERE person = ?", person);
    for (const { key, kind, label, added, used } of keys)
      this.#all(
        `INSERT OR REPLACE INTO keys (key, person, kind, label, added, used) VALUES (?, ?, ?, ?, ?, ?)`,
        ...[key, person, kind, label, added ?? null, used ?? null],
      );
  }

  /** Each person's keys, by their name. */
  byPerson(): Map<string, HostKey[]> {
    const all = new Map<string, HostKey[]>();
    for (const row of this.#all("SELECT * FROM keys ORDER BY added, key")) {
      const person = String(row.person);
      const its = all.get(person) ?? [];
      all.set(person, its);
      its.push({
        key: String(row.key),
        kind: row.kind === "passkey" ? "passkey" : "device",
        label: String(row.label),
        ...(row.added === null ? {} : { added: Number(row.added) }),
        ...(row.used === null ? {} : { used: Number(row.used) }),
      });
    }
    return all;
  }
}
