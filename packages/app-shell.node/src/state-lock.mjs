// The state folder a server launch runs its server halves on (launch.mjs). With no `data`, every
// launch of an app would share one folder of the app's own (kept across runs), and two at once
// (parallel e2e files) would open the same Durable Object SQLite: workerd then fails with
// SQLITE_BUSY (statewalker/statewalker-platform#214). So a launch claims the shared folder with a
// lock file naming its process; a launch that finds it held by a live one runs on a temporary
// folder of its own, removed when it closes.
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LOCK = "launch.lock";

/** The shared folders this process holds: a second launch in the same process finds them held. */
const held = new Set();

/** Whether process `pid` runs. */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Another user's process: it runs.
    return /** @type {{ code?: string }} */ (error).code === "EPERM";
  }
}

/**
 * Takes the lock in `dir` for this process; false when another launch holds it. Only the atomic
 * create (`wx`) ever grants the lock, so two launches never both hold it. A lock left by a launch
 * that died is cleared for the next one, and this launch runs on a folder of its own: clearing it
 * moves it aside atomically first, so of two launches racing on one stale lock only one clears it,
 * and a live lock moved by mistake is put back.
 */
function lock(dir) {
  if (held.has(dir)) return false;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, LOCK);
  try {
    writeFileSync(path, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    let pid;
    try {
      pid = Number(readFileSync(path, "utf8").trim());
    } catch {
      return false; // gone meanwhile: another launch is clearing or taking it
    }
    if (pid === process.pid || alive(pid)) return false;
    const aside = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}`;
    try {
      renameSync(path, aside);
    } catch {
      return false; // another launch moved it first
    }
    let moved;
    try {
      moved = Number(readFileSync(aside, "utf8").trim());
    } catch {}
    if (moved === pid) rmSync(aside, { force: true });
    else renameSync(aside, path); // a live launch's lock, written meanwhile: back in place
    return false;
  }
}

/**
 * The state folder for a launch with no `data`: `shared` when no live launch holds it, else a
 * temporary folder of its own. `release()` frees the shared folder, or removes the own one.
 *
 * @param {string} shared
 * @returns {{ dir: string; release: () => void }}
 */
export function claimState(shared) {
  if (lock(shared)) {
    held.add(shared);
    return {
      dir: shared,
      release() {
        if (!held.delete(shared)) return;
        rmSync(join(shared, LOCK), { force: true });
      },
    };
  }
  const own = mkdtempSync(join(tmpdir(), "launch-state-"));
  return {
    dir: own,
    release() {
      rmSync(own, { recursive: true, force: true });
    },
  };
}
