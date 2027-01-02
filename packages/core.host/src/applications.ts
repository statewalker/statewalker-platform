// The applications of a host: every app runtime by an ID that never changes and a name its owner
// gives it, with who may open it. Kept in the object of the host's people (people.ts), in two SQL
// tables. An index only: each runtime says again who may do what in it, and tells this one of its
// changes (runtime-cell.ts `register`).

import { roleOf } from "@statewalker/core.sdk/access";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { newTitle } from "./visitor-names.js";

type Level = Parameters<typeof roleOf>[0];

const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const LENGTH = 12;
/** The longest name. */
export const MAX_APPLICATION_NAME = 80;

/** What an application's ID looks like. */
export const isApplicationId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-z0-9]{12}$/.test(id);

/** A new ID at random: 12 of 36 letters and digits, 62 bits. */
export function newApplicationId(): string {
  let id = "";
  while (id.length < LENGTH)
    // 252 = 7 × 36: each letter is as likely as any other
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH)))
      if (byte < 252 && id.length < LENGTH) id += LETTERS[byte % 36];
  return id;
}

/** An application as its runtime tells of it. */
export interface ApplicationFacts {
  /** The application it runs (`org.statewalker.notes`). */
  kind: string;
  owner: string;
  /** Who else may open it: by name, or by key as the access lists hold people. */
  members: Record<string, Level>;
  /** What it was called, on a host it came from. */
  known?: ApplicationName;
  removed?: boolean;
}

/** What people call it. */
export interface ApplicationName {
  id: string;
  name: string;
}

/** An application in somebody's list. */
export interface ListedApplication extends ApplicationName {
  /** Its app runtime's address, `<owner>/<name>`. */
  runtime: string;
  kind: string;
  owner: string;
  /** What who asks is in it. */
  role: ReturnType<typeof roleOf>;
  /** How many others may open it. */
  others: number;
  /** When it was made here, and last opened (ms since the epoch). */
  created: number;
  used: number;
}

export class Applications {
  readonly #sql: DoSqlStorage["sql"];
  #made = false;

  constructor(sql: DoSqlStorage["sql"]) {
    this.#sql = sql;
  }

  /** The tables are made when first asked for: every person's profile is an object of this class,
   * and one alone keeps the host's. */
  #all(query: string, ...values: unknown[]): Record<string, unknown>[] {
    if (!this.#made) {
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS applications (
        id TEXT PRIMARY KEY, runtime TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL,
        owner TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL, removed INTEGER)`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS application_members (
        application TEXT NOT NULL, who TEXT NOT NULL, level TEXT NOT NULL,
        PRIMARY KEY (application, who))`);
      this.#sql.exec(
        "CREATE INDEX IF NOT EXISTS application_members_who ON application_members (who)",
      );
      this.#made = true;
    }
    return this.#sql.exec(query, ...values).toArray();
  }

  #at(runtime: string): ApplicationName | undefined {
    const [row] = this.#all("SELECT id, name FROM applications WHERE runtime = ?", runtime);
    return row && { id: String(row.id), name: String(row.name) };
  }

  #free = (id: string) => !this.#all("SELECT 1 FROM applications WHERE id = ?", id).length;

  /** `runtime` tells what it is now, and that it is in use: its ID and name, made the first time.
   * The ID it asks for (`known`, or the end of its address) is its own where nobody has it. */
  tell(
    runtime: string,
    { kind, owner, members, known, removed }: ApplicationFacts,
    now = Date.now(),
  ) {
    let its = this.#at(runtime);
    if (its)
      this.#all(
        "UPDATE applications SET kind = ?, owner = ?, used = ?, removed = ? WHERE id = ?",
        ...[kind, owner, now, removed ? now : null, its.id],
      );
    else {
      const end = runtime.split("/").at(-1);
      const wanted = [known?.id, end].find((id) => isApplicationId(id) && this.#free(id));
      let id = wanted ?? newApplicationId();
      while (!wanted && !this.#free(id)) id = newApplicationId();
      its = { id, name: known?.name ?? newTitle() };
      this.#all(
        "INSERT INTO applications (id, runtime, name, kind, owner, created, used, removed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ...[id, runtime, its.name, kind, owner, now, now, removed ? now : null],
      );
    }
    this.#all("DELETE FROM application_members WHERE application = ?", its.id);
    for (const [who, level] of Object.entries({ ...members, [owner]: "admin" }))
      this.#all(
        "INSERT INTO application_members (application, who, level) VALUES (?, ?, ?)",
        ...[its.id, who, level],
      );
    return its;
  }

  rename(runtime: string, name: string): ApplicationName | undefined {
    this.#all("UPDATE applications SET name = ? WHERE runtime = ?", name, runtime);
    return this.#at(runtime);
  }

  /** `runtime` is gone for good. */
  forget(runtime: string): void {
    const its = this.#at(runtime);
    if (!its) return;
    this.#all("DELETE FROM application_members WHERE application = ?", its.id);
    this.#all("DELETE FROM applications WHERE id = ?", its.id);
  }

  /** Which of `runtimes` this host's list has not heard of yet. */
  unknown(runtimes: string[]): string[] {
    return runtimes.filter((runtime) => !this.#at(runtime));
  }

  /** The applications that somebody may open, the last used first. `who`: their name, and the key
   * and the teams their token names. */
  of(who: string[]): ListedApplication[] {
    const marks = who.map(() => "?").join(", ");
    const rows = this.#all(
      `SELECT a.*, m.level, (SELECT count(*) FROM application_members o WHERE o.application = a.id) AS members
       FROM applications a JOIN application_members m ON m.application = a.id
       WHERE m.who IN (${marks}) AND a.removed IS NULL ORDER BY a.used DESC, a.id`,
      ...who,
    );
    const order = ["admin", "write", "read"];
    const found = new Map<string, ListedApplication & { level: string }>();
    for (const row of rows) {
      const level = String(row.level);
      const before = found.get(String(row.id));
      // given to the person and to their team: the most of both
      if (before && order.indexOf(before.level) <= order.indexOf(level)) continue;
      found.set(String(row.id), {
        id: String(row.id),
        name: String(row.name),
        runtime: String(row.runtime),
        kind: String(row.kind),
        owner: String(row.owner),
        role: roleOf(level as Level),
        level,
        others: Number(row.members) - 1,
        created: Number(row.created),
        used: Number(row.used),
      });
    }
    return [...found.values()].map(({ level: _, ...listed }) => listed);
  }
}
