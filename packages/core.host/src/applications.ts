// The applications of a host: every app runtime by an ID that never changes and a name its owner
// gives it, with who may open it. Kept in the object of the host's people (people.ts), in two SQL
// tables. An index only: each runtime says again who may do what in it, and tells this one of its
// changes (runtime-cell.ts `register`).

import { roleOf } from "@statewalker/core.sdk/access";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { isApplicationId, newApplicationId } from "./application-id.js";
import { COUNTED, type Counts } from "./use.js";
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

const FOUND_AT_ONCE = 50;

/** An application as a keeper of the host sees it: names, sizes and dates, nothing of what is in it. */
export interface FoundApplication extends Omit<ListedApplication, "role" | "mine" | "others"> {
  members: string[];
  bytes: number;
  /** In this month. */
  requests: number;
  modelTokens: number;
}
export interface FoundApplications {
  applications: FoundApplication[];
  /** Of all that were found, those that are not listed too. */
  total: number;
  bytes: number;
}

/** What somebody's applications used in a month (`GET /applications/use`). */
export interface MonthOfUse {
  month: string;
  applications: (Required<Counts> & {
    id: string;
    /** None once it is deleted for good: what it used stays counted. */
    name?: string;
    /** Deleted, and can be restored: it holds its storage until then. */
    removed?: boolean;
    /** Its storage now, and the most it held in the month. */
    held?: number;
    bytes: number;
  })[];
  days: (Required<Counts> & { day: string; bytes: number })[];
  /** What all of them hold now, and may hold; no limit without one. */
  bytes: number;
  limit?: number;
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
        owner TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL, removed INTEGER,
        bytes INTEGER NOT NULL DEFAULT 0)`);
      this.#sql.exec(`CREATE TABLE IF NOT EXISTS usage (
        application TEXT NOT NULL, day TEXT NOT NULL, owner TEXT NOT NULL, bytes INTEGER NOT NULL,
        ${COUNTED.map((what) => `${what} INTEGER NOT NULL DEFAULT 0`).join(", ")},
        PRIMARY KEY (application, day))`);
      this.#sql.exec("CREATE INDEX IF NOT EXISTS usage_owner ON usage (owner, day)");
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

  /** Adds what `runtime` used to its row of today; a day that is over is not changed any more. Its
   * storage is the most it held that day. Answers who owns it; undefined when it is not listed. */
  use(runtime: string, bytes: number, counts: Counts, now = Date.now()): string | undefined {
    const [its] = this.#all("SELECT id, owner FROM applications WHERE runtime = ?", runtime);
    if (!its) return undefined;
    this.#all("UPDATE applications SET bytes = ? WHERE id = ?", bytes, its.id);
    if (counts.requests) this.#all("UPDATE applications SET used = ? WHERE id = ?", now, its.id);
    const day = new Date(now).toISOString().slice(0, 10);
    this.#all(
      `INSERT INTO usage (application, day, owner, bytes, ${COUNTED.join(", ")})
       VALUES (?, ?, ?, ?, ${COUNTED.map(() => "?").join(", ")})
       ON CONFLICT (application, day) DO UPDATE SET owner = excluded.owner,
         bytes = max(bytes, excluded.bytes),
         ${COUNTED.map((what) => `${what} = ${what} + excluded.${what}`).join(", ")}`,
      ...[its.id, day, its.owner, bytes, ...COUNTED.map((what) => Math.round(counts[what] ?? 0))],
    );
    return String(its.owner);
  }

  /** The runtime of the application with this ID. */
  runtimeOf(id: string): string | undefined {
    const [row] = this.#all("SELECT runtime FROM applications WHERE id = ?", id);
    return row && String(row.runtime);
  }

  /** The runtimes that `owners` own, the deleted ones too. */
  ownedBy(owners: string[]): string[] {
    const marks = owners.map(() => "?").join(", ");
    return this.#all(
      `SELECT runtime FROM applications WHERE owner IN (${marks}) ORDER BY runtime`,
      ...owners,
    ).map((row) => String(row.runtime));
  }

  /** Where these people are members of what others own, and as whom its access list has them. */
  sharedWith(names: string[]): { runtime: string; who: string }[] {
    const marks = names.map(() => "?").join(", ");
    return this.#all(
      `SELECT a.runtime, m.who FROM applications a JOIN application_members m ON m.application = a.id
       WHERE a.owner NOT IN (${marks}) AND (m.who IN (${marks}) OR m.name IN (${marks}))`,
      ...names,
      ...names,
      ...names,
    ).map((row) => ({ runtime: String(row.runtime), who: String(row.who) }));
  }

  /** Everybody who may open what somebody else owns, and has not deleted. */
  members(): { owner: string; who: string; name: string }[] {
    return this.#all(
      `SELECT a.owner, m.who, m.name FROM applications a
       JOIN application_members m ON m.application = a.id
       WHERE m.who <> a.owner AND m.name <> a.owner AND a.removed IS NULL`,
    ).map((row) => ({ owner: String(row.owner), who: String(row.who), name: String(row.name) }));
  }

  /** What each owner's applications are together. */
  byOwner(): Map<string, { applications: number; bytes: number; used: number }> {
    return new Map(
      this.#all(
        "SELECT owner, count(*) AS n, sum(bytes) AS bytes, max(used) AS used FROM applications GROUP BY owner",
      ).map((row) => [
        String(row.owner),
        { applications: Number(row.n), bytes: Number(row.bytes), used: Number(row.used) },
      ]),
    );
  }

  /** Everybody's applications, for a keeper of the host: those whose name, ID, kind, owner or member
   * has `search` in it, the last used first, `AT_ONCE` from `from` on. With what each used in this
   * month. */
  search(search: string, from: number, now = Date.now()): FoundApplications {
    const month = new Date(now).toISOString().slice(0, 7);
    const asked = search.trim().toLowerCase();
    const within = ["a.name", "a.id", "a.kind", "a.runtime", "a.owner"];
    const found = (column: string) => `instr(lower(${column}), ?) > 0`;
    const where = `WHERE (a.removed IS NULL OR a.removed > ?)
      AND (${within.map(found).join(" OR ")} OR EXISTS (SELECT 1
      FROM application_members m WHERE m.application = a.id AND ${found("m.name")}))`;
    const values = [now, ...within.map(() => asked), asked];
    const [all] = this.#all(
      `SELECT count(*) AS n, sum(a.bytes) AS bytes FROM applications a ${where}`,
      ...values,
    );
    return {
      total: Number(all?.n ?? 0),
      bytes: Number(all?.bytes ?? 0),
      applications: this.#all(
        `SELECT a.*, u.requests, u.modelTokens FROM applications a
         LEFT JOIN (SELECT application, sum(requests) AS requests, sum(modelTokens) AS modelTokens
                    FROM usage WHERE day BETWEEN ? AND ? GROUP BY application) u
           ON u.application = a.id
         ${where} ORDER BY a.used DESC, a.id LIMIT ${FOUND_AT_ONCE} OFFSET ?`,
        ...[`${month}-01`, `${month}-31`, ...values, from],
      ).map((row) => ({
        id: String(row.id),
        name: String(row.name),
        runtime: String(row.runtime),
        kind: String(row.kind),
        owner: String(row.owner),
        members: this.#others(String(row.id), [String(row.owner)]),
        created: Number(row.created),
        used: Number(row.used),
        bytes: Number(row.bytes),
        requests: Number(row.requests ?? 0),
        modelTokens: Number(row.modelTokens ?? 0),
        ...(row.removed === null ? {} : { removed: Number(row.removed) }),
      })),
    };
  }

  /** The bytes that the applications of `owners` hold now, the deleted ones that can be restored too. */
  held(owners: string[]): number {
    const marks = owners.map(() => "?").join(", ");
    const [row] = this.#all(
      `SELECT sum(bytes) AS bytes FROM applications WHERE owner IN (${marks})`,
      ...owners,
    );
    return Number(row?.bytes ?? 0);
  }

  /** What the applications of `owners` used in `month` ("2027-01"): each one's sum, the most storage
   * first, and each day's. */
  usedIn(month: string, owners: string[]): Omit<MonthOfUse, "bytes" | "limit"> {
    const marks = owners.map(() => "?").join(", ");
    const sums = COUNTED.map((what) => `sum(u.${what}) AS ${what}`).join(", ");
    const within = [...owners, `${month}-01`, `${month}-31`];
    const where = `WHERE u.owner IN (${marks}) AND u.day BETWEEN ? AND ?`;
    const countsOf = (row: Record<string, unknown>) =>
      Object.fromEntries(COUNTED.map((what) => [what, Number(row[what])])) as Required<Counts>;
    return {
      month,
      applications: this.#all(
        `SELECT u.application, a.name, a.removed, a.bytes AS held, max(u.bytes) AS bytes, ${sums}
         FROM usage u LEFT JOIN applications a ON a.id = u.application ${where}
         GROUP BY u.application ORDER BY a.id IS NULL, held DESC, u.application`,
        ...within,
      ).map((row) => ({
        id: String(row.application),
        ...(row.name === null ? {} : { name: String(row.name), held: Number(row.held) }),
        ...(row.removed === null ? {} : { removed: true }),
        bytes: Number(row.bytes),
        ...countsOf(row),
      })),
      days: this.#all(
        `SELECT u.day, sum(u.bytes) AS bytes, ${sums} FROM usage u ${where} GROUP BY u.day ORDER BY u.day`,
        ...within,
      ).map((row) => ({ day: String(row.day), bytes: Number(row.bytes), ...countsOf(row) })),
    };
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
