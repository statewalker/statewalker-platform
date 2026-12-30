// Fragments for the tests, built by hand: archives of today's form, and git repositories of their
// releases made with the git CLI, as another's tools would.

import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  archiveFile,
  archiveFiles,
  type BuiltArchive,
  type FragmentManifest,
  fragmentManifest,
  manifestText,
} from "@statewalker/core.sdk/archive";
import { git, put } from "./cli.js";

export interface Made {
  id: string;
  version: string;
  requires?: Record<string, string>;
  title?: string;
  network?: string[];
  platform?: string;
  /** The runtime half's code. */
  code?: string;
  /** The platform modules it imports. */
  imports?: string[];
}

export async function archive(o: Made): Promise<BuiltArchive> {
  const { id, version, requires = {}, title = id, network, platform = "*" } = o;
  const code = o.code ?? `export default { id: "${id}", version: "${version}" };`;
  const runtime = await archiveFile("runtime", {
    code,
    imports: o.imports ?? [],
    optional: [],
  });
  const facts = {
    id,
    server: true,
    declared: {
      title,
      commands: [],
      requires: Object.keys(requires).map((f) => ({ kind: "adapter", token: `${f}/api` })),
    },
  };
  const manifest: FragmentManifest = fragmentManifest({
    pkg: {
      name: `@example/${id}`,
      version,
      description: `What ${title} does`,
      dependencies: { "@statewalker/core.sdk": platform },
      statewalker: { requires, ...(network ? { network } : {}) },
    },
    facts,
    files: archiveFiles(facts, { runtime }),
  });
  return { manifest, files: { "runtime.js": code } };
}

export const digestOf = (made: BuiltArchive) =>
  createHash("sha256").update(manifestText(made.manifest)).digest("hex");

/** Writes `made`'s files into the folder `dir`. */
export function putArchive(dir: string, made: BuiltArchive) {
  put(dir, "fragment.json", manifestText(made.manifest));
  for (const [file, code] of Object.entries(made.files)) put(dir, file, code);
}

/** Adds releases to the git repository `<root>/<name>`, made when there is none; its folder. */
export async function release(root: string, name: string, ...all: Made[]): Promise<string> {
  const dir = join(root, name);
  git(root, "init", "-q", "-b", "main", name);
  for (const one of all) {
    putArchive(dir, await archive(one));
    git(dir, "add", ".");
    git(dir, "commit", "-q", "--allow-empty", "-m", one.version);
    git(dir, "tag", "-a", "-m", one.version, `${one.id}@${one.version}`);
  }
  return dir;
}
