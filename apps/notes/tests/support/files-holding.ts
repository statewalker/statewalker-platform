// The search the secrets e2e test makes for a key left on disk (secrets.e2e.test.ts).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** How the search reads folders: node's, or a stand-in in a test. */
export interface Folders {
  readonly readdir: (path: string) => string[];
}

/**
 * Every regular file under `dir` whose bytes hold `needle` (FIFOs and sockets skipped). What it
 * cannot read is not ours, folders included: another user's folder appears in the temporary folder
 * meanwhile (systemd's private folders, statewalker/statewalker-platform#202).
 */
export function filesHolding(
  dir: string,
  needle: string,
  folders: Folders = { readdir: (path) => readdirSync(path) },
): string[] {
  const found: string[] = [];
  const bytes = Buffer.from(needle);
  const walk = (path: string) => {
    let stats: ReturnType<typeof statSync>;
    try {
      stats = statSync(path);
    } catch {
      return; // gone meanwhile
    }
    if (stats.isDirectory()) {
      let entries: string[];
      try {
        entries = folders.readdir(path);
      } catch {
        return; // unreadable, or gone meanwhile: not ours
      }
      for (const entry of entries) walk(join(path, entry));
    } else if (stats.isFile()) {
      try {
        if (readFileSync(path).includes(bytes)) found.push(path);
      } catch {
        // unreadable: not ours
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return found;
}
