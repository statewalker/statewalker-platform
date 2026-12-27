// How the indexes follow the files (statewalker/statewalker-root#862): one index per project (a
// folder with `.project/manifest.json`, or a declared one: core.sdk's `Projects`), and one for
// each mount's files outside its projects. The build fragment's chain reads the files and fills the
// indexes (`Products`, ./steps.ts), as the runtime, so an index is the same whoever used it last;
// what each caller may read is decided at search (`access.check`).
//
// The chain works on a project once someone asks for it; a search asks for the index of words and
// waits for it. Where there are vectors to make, or another index to catch up with, the runtime
// asks when it wakes, or when a project is made: that takes a while, and is ready sooner.

import { type Mount, Projects as ProjectsToken, type Workspace } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import type { IndexReport } from "./api.js";
import { at } from "./blocks.js";
import type { ServerPart, Ways } from "./server.js";
import { PARTS_STEP, takenWays, WORDS_ROWS, WORDS_STEP, type WordsRow } from "./steps.js";

/** How long a search waits for the index of parts of words (ms): made anew it takes long, and the
 * words are found meanwhile. */
const PARTS_WAIT_MS = 1000;

/** A project's files as its index sees them. */
export interface ProjectScope {
  /** Its folder's URI (`resource://<mount>[/<path>]`): the index's name. */
  project: string;
  mount: Mount;
}

const trim = (uri: string) => uri.replace(/\/+$/, "");

/** Every index's scope: the projects, and each mount's root unless a project is there. */
export async function scopesOf(ws: Workspace): Promise<ProjectScope[]> {
  const projects = ws.registry.has(ProjectsToken.id)
    ? (await ws.require(ProjectsToken).list()).map((p) => trim(p.uri))
    : [];
  const out: ProjectScope[] = [];
  for (const mount of ws.mounts()) {
    if (!mount.get(ProjectFiles)?.files) continue;
    const root = trim(mount.root);
    const mine = projects.filter((p) => p === root || p.startsWith(`${root}/`));
    const roots = mine.includes(root) ? mine : [root, ...mine];
    for (const project of roots) {
      out.push({ project, mount });
    }
  }
  return out.sort((a, b) => a.project.localeCompare(b.project));
}

/** The scope holding `uri` (the deepest), and `uri`'s path in it ("" for its folder). */
export function scopeOf(
  scopes: readonly ProjectScope[],
  uri: string,
): { scope: ProjectScope; path: string } | undefined {
  const u = trim(uri);
  let best: ProjectScope | undefined;
  for (const s of scopes)
    if (
      (u === s.project || u.startsWith(`${s.project}/`)) &&
      s.project.length > (best?.project.length ?? -1)
    )
      best = s;
  return best && { scope: best, path: u === best.project ? "" : u.slice(best.project.length + 1) };
}

/** What bringing an index up to date did, with the paths (in the project), so that what is
 * reported to a caller counts only what they may see. */
export interface Synced extends IndexReport {
  paths: { documents: string[]; added: string[]; updated: string[]; removed: string[] };
}

/** The indexes of one workspace while its runtime is awake, kept up to date by the chain. */
export class Indexes {
  #ws: Workspace;
  /** As the runtime: the indexes are not the caller's. */
  #server: ServerPart;
  /** When each project's files were looked at, as far as its index was compared with them. */
  #compared = new Map<string, number>();
  #ways: string | undefined;
  /** The projects the chain works on since this wake: it follows their files by itself. */
  #followed = new Set<string>();
  #tidied = false;

  constructor(ws: Workspace, server: ServerPart) {
    this.#ws = ws;
    this.#server = server;
  }

  get #products() {
    return this.#ws.requireFor(Products, undefined);
  }

  /** The files a project's index holds, by path, with their numbers. */
  async #rows({ project }: ProjectScope, prefix = ""): Promise<Map<string, number>> {
    const rows = await this.#products.rows<WordsRow>(project, WORDS_ROWS);
    return new Map(rows.filter((r) => at(prefix)(r.path)).map((r) => [r.path, r.value.rev]));
  }

  /** Takes the settings: turned on or off, a way to find is a step more or less. */
  async heed(ways: Ways): Promise<void> {
    const now = JSON.stringify(ways);
    if (this.#ways === now) return;
    const first = this.#ways === undefined;
    this.#ways = now;
    // before the steps run again: what is dropped after is lost
    await this.#server.follow(ways);
    if (!first || takenWays.get(this.#ws) !== now) this.#products.refresh();
  }

  /** The indexes `scopes` names, up to date with their files. */
  async ready(scopes: readonly ProjectScope[], ways: Ways): Promise<void> {
    await this.heed(ways);
    for (const scope of scopes) {
      await this.#bring(scope);
      if (!ways.parts) continue;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        this.#products
          .ready(scope.project, [PARTS_STEP])
          .catch((e) => console.error(`${scope.project}: parts of words are not indexed:`, e)),
        new Promise((r) => {
          timer = setTimeout(r, PARTS_WAIT_MS);
        }),
      ]).finally(() => clearTimeout(timer));
    }
  }

  /** The index of words up to date with its files; the slower ones go on by themselves. */
  async #bring(scope: ProjectScope): Promise<void> {
    this.#followed.add(scope.project);
    try {
      await this.#products.ready(scope.project, [WORDS_STEP]);
      await this.#compare(scope);
    } catch (e) {
      // the next change tries again
      this.#followed.delete(scope.project);
      throw e;
    }
  }

  /** After each look at a project's files: an index and the chain that fills it are kept apart, so
   * one of them may be lost, or put back as it was, without the other. */
  async #compare(scope: ProjectScope): Promise<void> {
    const { project } = scope;
    const { scanned } = await this.#products.state(project);
    if (!scanned || this.#compared.get(project) === scanned) return;
    this.#compared.set(project, scanned);
    const differ = async () => this.#server.compare(project, [...(await this.#rows(scope))]);
    let { strays, missing } = await differ();
    if (strays.length || missing.length) {
      // a file being put, or taken out, just now is neither: looked at again once that is done
      await this.#products.ready(project, [WORDS_STEP]);
      const still = await differ();
      strays = strays.filter((path) => still.strays.includes(path));
      missing = missing.filter((path) => still.missing.includes(path));
    }
    for (const path of strays) await this.#server.remove(project, path);
    if (missing.length) await this.#products.ready(project, [WORDS_STEP], { force: true });
    await this.#server.scanned(project, scanned);
    if (this.#tidied) return;
    this.#tidied = true;
    await this.#server.keep((await scopesOf(this.#ws)).map((s) => s.project));
  }

  /** Has the chain work on the projects that need it now, and on those made later. */
  async ahead(ways: Ways): Promise<void> {
    await this.heed(ways);
    if (this.#ws.registry.has(ProjectChanges.id))
      this.#ws.require(ProjectChanges).subscribe(({ uris }) => {
        // a change there may make a project
        if (uris.some((u) => u.split("/").includes(".project")))
          void this.#first().catch((e) => console.error("indexing a new project failed:", e));
        void this.#follow(uris).catch((e) => console.error("indexing a change failed:", e));
      });
    await this.#first();
  }

  /** Has the chain work on the projects of the files that changed, where there is an index: it
   * follows only those that someone asked it for since the runtime woke. */
  async #follow(uris: readonly string[]): Promise<void> {
    const scopes = await scopesOf(this.#ws);
    // the chain forgets a project that is gone: one put back is taken up again
    const there = new Set(scopes.map((s) => s.project));
    for (const project of this.#followed)
      if (!there.has(project) || uris.some((uri) => uri.startsWith(`${project}/.project`)))
        this.#followed.delete(project);
    const changed = uris.flatMap((uri) => scopeOf(scopes, uri)?.scope ?? []);
    const asleep = [...new Set(changed)].filter((s) => !this.#followed.has(s.project));
    if (!asleep.length) return;
    const indexed = new Set(await this.#server.indexed());
    for (const scope of asleep)
      if (indexed.has(scope.project))
        await this.#bring(scope).catch((e) =>
          console.error(`${scope.project}: a change was not indexed:`, e),
        );
  }

  async #first(): Promise<void> {
    if (!this.#ways) return;
    const ways = JSON.parse(this.#ways) as Ways;
    const scopes = await scopesOf(this.#ws);
    const late = await this.#server.late(
      scopes.map((s) => s.project),
      ways,
    );
    for (const scope of scopes) if (late.includes(scope.project)) await this.#bring(scope);
  }

  /** Looks at the files at or under `prefix` now (all: a scan), and says what changed. */
  async reindex(scope: ProjectScope, ways: Ways, prefix = "", force = false): Promise<Synced> {
    const { project } = scope;
    await this.heed(ways);
    const before = await this.#rows(scope, prefix);
    const again = { ...(prefix ? { path: prefix } : {}), ...(force ? { force } : {}) };
    await this.#products.ready(project, [WORDS_STEP, PARTS_STEP], again);
    await this.#compare(scope);
    const after = await this.#rows(scope, prefix);
    const documents = [...after.keys()];
    const paths = {
      documents,
      added: documents.filter((p) => !before.has(p)),
      updated: documents.filter((p) => before.has(p) && before.get(p) !== after.get(p)),
      removed: [...before.keys()].filter((p) => !after.has(p)),
    };
    return {
      project,
      documents: documents.length,
      added: paths.added.length,
      updated: paths.updated.length,
      removed: paths.removed.length,
      paths,
    };
  }
}

const byWorkspace = new WeakMap<Workspace, Indexes>();
/** The workspace's indexes; `server` is the server part acting as the runtime. */
export function indexesOf(ws: Workspace, server: ServerPart): Indexes {
  let indexes = byWorkspace.get(ws);
  if (!indexes) {
    indexes = new Indexes(ws, server);
    byWorkspace.set(ws, indexes);
  }
  return indexes;
}
