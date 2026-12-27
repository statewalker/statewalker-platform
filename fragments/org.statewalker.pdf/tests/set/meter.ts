// What a host takes: the processor time and the memory of its processes, as Linux counts them, and
// the size of the databases it keeps.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** A second of processor time, in the ticks of /proc. */
const TICKS = 100;

export interface Usage {
  /** Seconds of one processor. */
  cpu: number;
  /** The most memory its processes held so far, and what they hold now (MB). */
  peak: number;
  memory: number;
}

const read = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return ""; // the process ended meanwhile
  }
};

/** The processes whose command line holds `mark`, except this one. */
const processes = (mark: string) =>
  readdirSync("/proc").filter(
    (id) => /^\d+$/.test(id) && Number(id) !== process.pid && read(`/proc/${id}/cmdline`).includes(mark),
  );

export function usage(mark: string): Usage {
  const total: Usage = { cpu: 0, peak: 0, memory: 0 };
  for (const id of processes(mark)) {
    // after the name, which may hold spaces: utime and stime are the 14th and 15th fields
    const fields = read(`/proc/${id}/stat`).split(") ").pop()?.split(" ") ?? [];
    total.cpu += (Number(fields[11] ?? 0) + Number(fields[12] ?? 0)) / TICKS;
    const status = read(`/proc/${id}/status`);
    const kb = (name: string) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(status)?.[1] ?? 0);
    total.peak += kb("VmHWM") / 1024;
    total.memory += kb("VmRSS") / 1024;
  }
  return total;
}

/** What the databases under `data` hold, in bytes, by what it is for. */
export type Volume = Record<"files" | "texts" | "recognized" | "words" | "parts" | "vectors", number>;

const databases = (data: string) =>
  readdirSync(data, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".sqlite"))
    .map((f) => join(data, f));

/** The database that holds the search's indexes. */
export const searchDatabase = (data: string): string | undefined =>
  databases(data).find((path) => tables(path).some(([name]) => name.startsWith("idx_i")));

function tables(path: string): [name: string, bytes: number][] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db
      .prepare(
        "SELECT m.tbl_name AS name, sum(s.pgsize) AS bytes FROM dbstat s JOIN sqlite_master m ON m.name = s.name GROUP BY 1",
      )
      .all()
      .map(({ name, bytes }) => [String(name), Number(bytes)]);
  } finally {
    db.close();
  }
}

export const allTables = (data: string) =>
  databases(data).map((path) => ({ path, size: statSync(path).size, tables: tables(path) }));
