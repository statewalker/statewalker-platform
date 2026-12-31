// What a CellB runtime in this process gives the moves of whole applications to and from it
// (core.host moving.ts): the local host, and the devkit's server.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deserialize } from "node:v8";
import type { CellRuntime } from "@statewalker/cellb";
import type { MovingHost, StoredDatabase } from "@statewalker/core.host/moving";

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
