// The git CLI, hermetic: no user or system configuration, a fixed identity.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "git-home-"));
const env = {
  PATH: process.env.PATH ?? "",
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
  GIT_AUTHOR_NAME: "Cli",
  GIT_AUTHOR_EMAIL: "cli@example.com",
  GIT_COMMITTER_NAME: "Cli",
  GIT_COMMITTER_EMAIL: "cli@example.com",
};

/** The git CLI's stdout in `cwd`. */
export const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] }).toString();

/** A new empty folder. */
export const folder = (prefix = "git-") => mkdtempSync(join(tmpdir(), prefix));

/** Writes a file, making its folders. */
export function put(dir: string, path: string, text: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}
