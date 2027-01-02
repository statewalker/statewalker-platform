// The applications of a host: every app runtime by an ID that never changes and a name its owner
// gives it, with who may open it. Kept in the object of the host's people (people.ts), in two SQL
// tables. An index only: each runtime says again who may do what in it, and tells this one of its
// changes (runtime-cell.ts `register`).

import { roleOf } from "@statewalker/core.sdk/access";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { isApplicationId, newApplicationId } from "./application-id.js";
import { newTitle } from "./visitor-names.js";

type Level = Parameters<typeof roleOf>[0];

/** The longest name. */
export const MAX_APPLICATION_NAME = 80;

/** An application as its runtime tells of it. */
export interface ApplicationFacts {
  /** The application it runs (`org.statewalker.notes`). */
  kind: string;
  owner: string;
  /** Who else may open it: by name, or by key as the access lists hold people. */
  members: Record<string, Level>;
  /** The names of the members whose keys `members` holds. */
  names?: Record<string, string>;
  /** What it was called, on a host it came from. */
  known?: ApplicationName;
  /** Its owner deleted it: until when it can be restored (ms since the epoch). */
  removed?: number;
}

/** What people call it. */
export interface ApplicationName {
  id: string;
  name: string;
  /** Who owns it, as others see them. */
  owner?: string;
}

/** An application in somebody's list. */
export interface ListedApplication extends ApplicationName {
  /** Its app runtime's address, `<owner>/<name>`. */
  runtime: string;
  kind: string;
  owner: string;
  /** What who asks is in it. */
  role: ReturnType<typeof roleOf>;
  /** Whether it is the person's own, or their team's: they delete it, others leave it. */
  mine: boolean;
  /** How many others may open it. */
  others: number;
  /** Who they are, for its owners. */
  members?: string[];
  /** When it was made here, and last opened (ms since the epoch). */
  created: number;
  used: number;
  /** Deleted by its owner: until when it can be restored. Only in the owner's own list. */
  removed?: number;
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
        application TEXT NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL, level TEXT NOT NULL,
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

  /** The names of an application's members but `who`. */
  #others = (id: string, who: string[]) =>
    this.#all("SELECT who, name FROM application_members WHERE application = ? ORDER BY name", id)
      .filter((row) => !who.includes(String(row.who)))
      .map((row) => String(row.name));

  #free = (id: string) => !this.#all("SELECT 1 FROM applications WHERE id = ?", id).length;

  /** `runtime` tells what it is now, and that it is in use: its ID and name, made the first time.
   * The ID it asks for (`known`, or the end of its address) is its own where nobody has it. */
  tell(
    runtime: string,
    { kind, owner, members, names = {}, known, removed }: ApplicationFacts,
    now = Date.now(),
  ) {
    let its = this.#at(runtime);
    if (its)
      this.#all(
        "UPDATE applications SET kind = ?, owner = ?, used = ?, removed = ? WHERE id = ?",
        ...[kind, owner, now, removed ?? null, its.id],
      );
    else {
      const end = runtime.split("/").at(-1);
      const wanted = [known?.id, end].find((id) => isApplicationId(id) && this.#free(id));
      let id = wanted ?? newApplicationId();
      while (!wanted && !this.#free(id)) id = newApplicationId();
      its = { id, name: known?.name ?? newTitle() };
      this.#all(
        "INSERT INTO applications (id, runtime, name, kind, owner, created, used, removed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ...[id, runtime, its.name, kind, owner, now, now, removed ?? null],
      );
    }
    this.#all("DELETE FROM application_members WHERE application = ?", its.id);
    for (const [who, level] of Object.entries({ ...members, [owner]: "admin" }))
      this.#all(
        "INSERT INTO application_members (application, who, name, level) VALUES (?, ?, ?, ?)",
        ...[its.id, who, names[who] ?? who, level],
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

  /** The applications that somebody may open, the last used first, and after them those of their own
   * that were deleted and can be restored. `names`: their name and the teams their token names, which
   * may own one; `who`: what the access lists call them (`principalsOf`). */
  of(names: string[], who = names, now = Date.now()): ListedApplication[] {
    const marks = (all: string[]) => all.map(() => "?").join(", ");
    const rows = this.#all(
      `SELECT a.*, m.level, (SELECT count(*) FROM application_members o WHERE o.application = a.id) AS members
       FROM applications a JOIN application_members m ON m.application = a.id
       WHERE (m.who IN (${marks(who)}) OR (m.who = a.owner AND a.owner IN (${marks(names)})))
         AND (a.removed IS NULL OR (a.removed > ? AND a.owner IN (${marks(names)})))
       ORDER BY a.removed IS NOT NULL, a.used DESC, a.id`,
      ...[...who, ...names, now, ...names],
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
        mine: names.includes(String(row.owner)),
        others: Number(row.members) - 1,
        ...(level === "admin" ? { members: this.#others(String(row.id), [...names, ...who]) } : {}),
        created: Number(row.created),
        used: Number(row.used),
        ...(row.removed === null ? {} : { removed: Number(row.removed) }),
      });
    }
    return [...found.values()].map(({ level: _, ...listed }) => listed);
  }
}
