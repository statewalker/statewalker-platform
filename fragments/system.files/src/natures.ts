// Natures (statewalker-root#857, ADR projects-natures-builders-and-history 9-10): what a project
// is. Fragments contribute them through the registry (`provide(Nature, …)` at the workspace
// level), each with a cheap synchronous detector over the project's files (`ProjectListing`),
// whose results are kept per project for its change version (the change stream's) and the
// registry's revision. The declaration and the manifest turn natures on or off over the
// detectors. The fragments a project's natures bring (a known nature's `fragments`, an unknown
// one's own fragment, its id's part before "/") and those its manifest names, when this runtime
// lacks them, are the project's `missing`, which the commands propose to the owner
// (`RuntimeApi.proposeInstall`): nothing is installed here.

import type { CommandScope, Mount, Workspace } from "@statewalker/core.kernel";
import { Access, command } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  Nature,
  type NatureSpec,
  Natures,
  ProjectChanges,
  ProjectFiles,
  type ProjectListing,
} from "./api.js";
import { refusing } from "./failures.js";
import { locate, workspaceOf } from "./ops.js";
import { type Describe, type SuggestNatures, switches } from "./projects.js";

/** How deep a detector sees a project's files, and how many paths at most. */
export const LISTING_DEPTH = 3;
export const LISTING_LIMIT = 2000;

/** A folder's files as detectors read them: dot folders and node_modules named, not entered. */
export async function listing(files: FilesApi, folder: string): Promise<ProjectListing> {
  const paths: string[] = [];
  const base = folder === "/" ? "" : folder.replace(/\/+$/, "");
  let level = [base || "/"];
  for (
    let depth = 0;
    depth < LISTING_DEPTH && level.length && paths.length < LISTING_LIMIT;
    depth++
  ) {
    const next: string[] = [];
    for (const dir of level)
      for await (const e of files.list(dir)) {
        const rel = e.path.slice(base.length + 1);
        const name = rel.split("/").pop() ?? "";
        paths.push(rel);
        if (paths.length >= LISTING_LIMIT) break;
        if (e.kind === "directory" && !name.startsWith(".") && name !== "node_modules")
          next.push(e.path);
      }
    level = next;
  }
  const set = new Set(paths);
  return { paths, has: (path) => set.has(path.replace(/^\/+/, "")) };
}

type Contributed = NatureSpec & { title: string; source: string };

/** The natures contributed here, best first: each owned by its fragment (its id, or
 * "<id>/<name>"); another's is ignored. */
function specs(ws: Workspace): Contributed[] {
  const out: Contributed[] = [];
  for (const p of ws.registry.match(ws, Nature.id)) {
    const spec = p.create(ws) as NatureSpec | undefined;
    if (!spec?.id) continue;
    if (spec.id !== p.source && !spec.id.startsWith(`${p.source}/`)) {
      console.warn(`system.files: ${p.source} contributes the nature "${spec.id}", not its own`);
      continue;
    }
    if (!out.some((s) => s.id === spec.id))
      out.push({ ...spec, title: spec.title ?? spec.id, source: p.source });
  }
  return out;
}

/** The natures whose detectors take this listing. A detector that throws takes nothing. */
const detect = (ws: Workspace, files: ProjectListing) =>
  specs(ws)
    .filter((s) => {
      try {
        return s.detect?.(files) === true;
      } catch (e) {
        console.warn(`system.files: the detector of ${s.id} failed:`, e);
        return false;
      }
    })
    .map((s) => s.id);

const ownerOf = (nature: string) => nature.split("/")[0] ?? nature;

export const natures = () => {
  type Detection = { version: number; revision: number; ids: string[] };
  /** project URI -> its detection over all its files (the runtime's own view), for a change
   * version and a registry revision */
  const detections = new WeakMap<Workspace, Map<string, Detection>>();
  /** per caller's compiled rules (the runtime keeps one per subject): their own detections, over
   * what they see (a hidden file shows no nature) */
  const callers = new WeakMap<(uri: string) => unknown, Map<string, Detection>>();

  const describe: Describe = async (mount: Mount, found, fields, caller) => {
    const ws = mount.workspace;
    const uri = found.path ? `${mount.root}/${found.path}` : mount.root;
    const version = ws.require(ProjectChanges).version(uri);
    const revision = ws.registry.revision;
    let cache = detections.get(ws);
    if (!cache) {
      cache = new Map();
      detections.set(ws, cache);
    }
    if (caller) {
      const rules = ws.require(Access).of({ caller });
      cache = callers.get(rules) ?? new Map();
      callers.set(rules, cache);
    }
    let hit = cache.get(uri);
    if (!hit || hit.version !== version || hit.revision !== revision) {
      const files = caller
        ? (() => {
            const at = locate({ workspace: ws, caller } as CommandScope, uri);
            return listing(at.files, at.path);
          })()
        : listing(mount.require(ProjectFiles).files, `/${found.path}`);
      hit = { version, revision, ids: detect(ws, await files) };
      cache.set(uri, hit);
    }
    const on = switches(fields.natures);
    const ids = [
      ...new Set([
        ...hit.ids.filter((id) => on.get(id) !== false),
        ...[...on].filter(([, yes]) => yes).map(([id]) => id),
      ]),
    ].sort();
    const known = new Map(specs(ws).map((s) => [s.id, s]));
    const installed = new Set(ws.registry.fragments());
    const wanted = [
      ...ids.flatMap((id) => {
        const spec = known.get(id);
        return spec ? (spec.fragments ?? []) : [ownerOf(id)];
      }),
      ...(Array.isArray(fields.fragments) ? fields.fragments.map(String) : []),
    ];
    const missing = [...new Set(wanted)].filter((id) => !installed.has(id)).sort();
    return { natures: ids, missing };
  };

  // over the folder as the caller sees it (a scope's FilesApi is guarded for its caller): a
  // hidden file shows no nature
  const suggest: SuggestNatures = async (at, folder) => {
    const located = locate(at, folder);
    return detect(workspaceOf(at), await listing(located.files, located.path));
  };

  const contributions = [
    command(
      Natures,
      refusing(Natures, async (ctx, { uri }) => {
        const natures = specs(ctx.workspace).map(({ id, title, source }) => ({
          id,
          title,
          source,
        }));
        if (!uri) return { natures };
        ctx.get(Access).assert(uri, "read", ctx);
        return { natures, detected: await suggest(ctx, uri) };
      }),
    ),
  ];
  return { describe, suggest, contributions };
};
