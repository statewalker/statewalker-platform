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
    (id) =>
      /^\d+$/.test(id) && Number(id) !== process.pid && read(`/proc/${id}/cmdline`).includes(mark),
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

/** What the databases hold, in bytes, by what it is for. */
export interface Volume {
  /** The project's files. */
  files: number;
  /** Their texts as the chain keeps them, and where it stands with each. */
  texts: number;
  /** The recognized pages. */
  recognized: number;
  /** The three indexes. */
  words: number;
  vectors: number;
  parts: number;
  /** All databases, as large as their files are. */
  disk: number;
}

const KINDS: [prefix: RegExp, kind: keyof Volume][] = [
  [/^fs_set_/, "files"],
  [/^fs_chain_/, "texts"],
  [/^(page|file|address)$/, "recognized"],
  [/^idx_i\d/, "words"],
  [/^idx_v\d/, "vectors"],
  [/^idx_g\d/, "parts"],
];

const databases = (data: string) =>
  readdirSync(data, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".sqlite"))
    .map((f) => join(data, f));

function asked<T>(path: string, query: string): T[] {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db.prepare(query).all() as T[];
  } finally {
    db.close();
  }
}

/** The tables of a database, with the bytes each takes with its indexes. */
const tables = (path: string) =>
  asked<{ name: string; bytes: number }>(
    path,
    "SELECT m.tbl_name AS name, sum(s.pgsize) AS bytes FROM dbstat s JOIN sqlite_master m ON m.name = s.name GROUP BY 1",
  );

export function volume(data: string): Volume {
  const total: Volume = {
    files: 0,
    texts: 0,
    recognized: 0,
    words: 0,
    vectors: 0,
    parts: 0,
    disk: 0,
  };
  for (const path of databases(data)) {
    total.disk += statSync(path).size;
    for (const { name, bytes } of tables(path)) {
      const kind = KINDS.find(([prefix]) => prefix.test(name))?.[1];
      if (kind) total[kind] += bytes;
    }
  }
  return total;
}

/** How many pages were recognized, with or without text. */
export function recognizedPages(data: string): number {
  for (const path of databases(data))
    if (tables(path).some(({ name }) => name === "address"))
      return asked<{ n: number }>(path, "SELECT count(*) AS n FROM page")[0]?.n ?? 0;
  return 0;
}

/** The database that holds the search's indexes, and the name of each. */
export function indexesIn(data: string) {
  for (const path of databases(data)) {
    const names = new Set(
      tables(path).flatMap(({ name }) => /^idx_([ivg]\d+)_/.exec(name)?.[1] ?? []),
    );
    if (names.size) return { path, names: [...names] };
  }
  throw new Error(`No index in ${data}`);
}
