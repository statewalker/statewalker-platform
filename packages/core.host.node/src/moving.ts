// What a CellB runtime in this process gives the moves of whole applications to and from it
// (core.host moving.ts): the local host, and the devkit's server.

import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deserialize } from "node:v8";
import type { CellRuntime } from "@statewalker/cellb";
import {
  type MoveLog,
  type MoveNote,
  type MovingHost,
  memoryLog,
  type StoredDatabase,
} from "@statewalker/core.host/moving";

/** Opens a database from its bytes, read-only and in a file of its own while it is read. */
function read(bytes: Uint8Array): StoredDatabase {
  const dir = mkdtempSync(join(tmpdir(), "sw-move-"));
  const drop = () => rmSync(dir, { recursive: true, force: true });
  try {
    const file = join(dir, "db.sqlite");
    writeFileSync(file, bytes, { mode: 0o600 });
    const db = new DatabaseSync(file, { readOnly: true });
    return {
      rows: (sql) => db.prepare(sql).all() as Record<string, unknown>[],
      close: () => {
        db.close();
        drop();
      },
    };
  } catch (e) {
    drop();
    throw e;
  }
}

/** `fetch`: the application's Worker. */
export function cellMoving(runtime: CellRuntime, fetch: MovingHost["fetch"]): Required<MovingHost> {
  return {
    fetch,
    moves: runtime.moves as unknown as MovingHost["moves"],
    object: (kind, name) =>
      (
        runtime.env[kind.toUpperCase()] as {
          getByName(n: string): ReturnType<MovingHost["object"]>;
        }
      ).getByName(name),
    read,
    deserialize: (bytes) => deserialize(bytes),
  };
}

/** The host's notes of the moves (core.host/moving `arrivals`), in a file of its data directory
 * `data`: each is written whole before its step. In memory without one, as the objects then are. */
export function moveLog(data?: string): MoveLog {
  if (!data) return memoryLog();
  const file = join(data, "moves.json");
  const notes: Record<string, MoveNote> = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : {};
  const kept = new Map(Object.entries(notes));
  const write = () => {
    writeFileSync(`${file}.new`, JSON.stringify(Object.fromEntries(kept)), {
      mode: 0o600,
      flush: true,
    });
    renameSync(`${file}.new`, file);
  };
  return {
    get: async (runtime) => kept.get(runtime),
    put: async (note) => {
      kept.set(note.runtime, note);
      write();
    },
    delete: async (runtime) => {
      if (kept.delete(runtime)) write();
    },
    list: async () => [...kept.values()],
  };
}
