// Projects in the one composite file system (statewalker-root#857, ADR
// projects-natures-builders-and-history 2-7): a project is a folder holding
// `.project/manifest.json`, wherever its mount attached the storage. Each mount is scanned when
// first asked, breadth by breadth down to `system.files/project-depth` levels, never inside a
// project (they do not nest), never into dot folders or node_modules; the result is cached per
// mount and dropped when a change touches a `.project` folder or anything outside the projects
// found (a new folder may hold one). The runtime configuration may declare projects (`projects:
// [{ path, ... }]`, by their folders' URIs), which exist without a manifest and whose fields win
// over it. What a caller
// gets is filtered by their path rules: a project whose folder they cannot see is absent, a
// manifest they cannot read is left out. Nothing in a manifest is read as access.

import type {
  CommandScope,
  Ctx,
  DeclaredProject,
  Mount,
  ProjectData,
  ProjectManifest,
  ProjectsApi,
  SettingsApi,
  Workspace,
} from "@statewalker/core.sdk";
import {
  Access,
  childUri,
  command,
  fail,
  Projects as ProjectsToken,
  pathIn,
  plainUri,
  provide,
  Settings,
} from "@statewalker/core.sdk";
import { tryReadText, writeText } from "@statewalker/webrun-files";
import {
  FileSelection,
  ID,
  MANIFEST,
  OpenAsProject,
  ProjectFiles,
  ProjectManifests,
  type ProjectManifestsApi,
  ProjectOf,
  Projects,
  SetNatures,
} from "./api.js";
import { refusing, resourceAt } from "./failures.js";
import { type Acting, ask, kindOf, locate } from "./ops.js";

/** A project found on a mount: its folder's path under the mount's root ("" for the root). */
export interface Found {
  path: string;
  declared?: DeclaredProject;
  manifest?: ProjectManifest;
  /** The manifest there is not a JSON object. */
  damaged?: boolean;
}

const trim = (path: string) => path.replace(/^\/+|\/+$/g, "");
const SKIPPED = new Set(["node_modules"]);

/** The manifest at a folder, parsed; `{}` and `damaged` for one that is not a JSON object;
 * undefined: none. */
async function readManifest(
  files: ProjectFiles["files"],
  path: string,
): Promise<Pick<Found, "manifest" | "damaged"> | undefined> {
  const text = await tryReadText(files, `${path ? `/${path}` : ""}/${MANIFEST}`).catch(
    () => undefined,
  );
  if (text === undefined) return undefined;
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value))
      return { manifest: value as ProjectManifest };
  } catch {
    // as one that is no object
  }
  return { manifest: {}, damaged: true };
}

/** The natures a declaration's or manifest's `natures` turns on (`true`) and off (`false`). */
export function switches(natures: ProjectManifest["natures"]): Map<string, boolean> {
  if (Array.isArray(natures)) return new Map(natures.map((n) => [String(n), true]));
  if (natures && typeof natures === "object")
    return new Map(Object.entries(natures).map(([n, on]) => [n, on === true]));
  return new Map();
}

/** `manifest` with natures turned on, off, or left to the files. A list of those turned on stays
 * one while none is off. */
export function withNatures(
  manifest: ProjectManifest,
  change: Readonly<Record<string, boolean | null>>,
): ProjectManifest {
  const next = switches(manifest.natures);
  for (const [nature, on] of Object.entries(change))
    if (on === null) next.delete(nature);
    else next.set(nature, on);
  const { natures, ...rest } = manifest;
  if (!next.size) return rest;
  const list =
    (natures === undefined || Array.isArray(natures)) && ![...next.values()].includes(false);
  return { ...manifest, natures: list ? [...next.keys()] : Object.fromEntries(next) };
}

/** What turns a found project into a caller's `ProjectData` beyond its fields: natures and the
 * fragments they miss (natures.ts). */
export type Describe = (
  project: Mount,
  found: Found,
  fields: ProjectManifest,
  /** Who it is for: natures are detected over what they see. */
  caller?: string,
) => Promise<{ natures: string[]; missing: string[] }>;

const plain: Describe = async (_project, _found, fields) => ({
  natures: [...switches(fields.natures)].filter(([, on]) => on).map(([n]) => n),
  missing: [],
});

export class Finder implements ProjectsApi {
  #ws: Workspace;
  #describe: Describe;
  #scans = new Map<string, Promise<Found[]>>();
  #done = new Map<string, Found[]>();

  constructor(ws: Workspace, describe: Describe = plain) {
    this.#ws = ws;
    this.#describe = describe;
    // every change, the runtime's and the outside's, passes here before its batch goes out
    ws.onChange((uri) => this.#changed(uri));
  }

  #changed(uri: string) {
    let mount: Mount;
    let path: string;
    try {
      const resource = this.#ws.resource(uri);
      mount = resource.mount;
      path = resource.path;
    } catch {
      return;
    }
    const found = this.#done.get(mount.name);
    const inside =
      found?.some((p) => (p.path === "" ? path !== "" : path.startsWith(`${p.path}/`))) ?? false;
    if (!found || !inside || path.split("/").includes(".project")) {
      const scanned = this.#done.has(mount.name);
      this.#scans.delete(mount.name);
      this.#done.delete(mount.name);
      // a mount scanned before is scanned again, so the workspace's projects stay current
      if (scanned) queueMicrotask(() => void this.found(mount).catch(() => {}));
    }
  }

  /** The projects of a mount (cached). */
  found(mount: Mount): Promise<Found[]> {
    let scan = this.#scans.get(mount.name);
    if (!scan) {
      const current: Promise<Found[]> = this.#scan(mount).then(async (found) => {
        // only the newest scan of a mount is kept, and published to the workspace
        if (this.#scans.get(mount.name) === current) {
          this.#done.set(mount.name, found);
          await this.#publish(mount, found);
        }
        return found;
      });
      scan = current;
      this.#scans.set(mount.name, scan);
      scan.catch(() => this.#scans.get(mount.name) === current && this.#scans.delete(mount.name));
    }
    return scan;
  }

  /** The runtime's own view of a mount's projects, as the workspace's `Project` handles. */
  async #publish(mount: Mount, found: Found[]) {
    const data = (await Promise.all(found.map((p) => this.#info(mount, p)))).filter(
      (d): d is ProjectData => !!d,
    );
    if (this.#done.get(mount.name) === found) this.#ws.setProjects(data, [mount.name]);
  }

  async #scan(mount: Mount): Promise<Found[]> {
    // a project's files shown once more (a version of it) are no other project
    if (mount.shows) return [];
    const { files } = mount.require(ProjectFiles);
    const depth = Number(await mount.require(Settings).get(`${ID}/project-depth`));
    // the runtime configuration's declarations of folders on this mount, by their paths in it
    const declared = this.#ws.declaredProjects().flatMap((d) => {
      const path = pathIn(mount.root, String(d.path ?? "").replace(/\/+$/, ""));
      return path === undefined ? [] : [{ ...d, path: trim(path) }];
    });
    const out: Found[] = [];
    const take = async (path: string) => {
      const decl = declared.find((d) => d.path === path);
      const read = await readManifest(files, path);
      if (!decl && !read) return false;
      out.push({ path, ...(decl ? { declared: decl } : {}), ...read });
      return true;
    };
    let level: string[] = [""];
    for (let at = 0; level.length; at++) {
      const next: string[] = [];
      for (const path of level) {
        if (await take(path)) continue;
        if (at >= depth) continue;
        for await (const e of files.list(path ? `/${path}` : "/")) {
          const name = e.path.split("/").pop() ?? "";
          if (e.kind !== "directory" || name.startsWith(".") || SKIPPED.has(name)) continue;
          next.push(path ? `${path}/${name}` : name);
        }
      }
      level = next.sort();
    }
    // a declaration below the depth stays; one inside a project found does not nest in it
    for (const d of declared)
      if (!out.some((p) => p.path === d.path || p.path === "" || d.path.startsWith(`${p.path}/`)))
        await take(d.path);
    return out;
  }

  async #info(mount: Mount, found: Found, caller?: string): Promise<ProjectData | undefined> {
    const uri = childUri(mount.root, found.path);
    const access = caller ? this.#ws.require(Access).of({ caller }) : undefined;
    if (access && access(uri) === "hidden") return undefined;
    const readable = access?.(`${uri}/${MANIFEST}`) !== "hidden";
    const manifest = readable ? found.manifest : undefined;
    const { path: _, ...declared } = found.declared ?? { path: "" };
    const fields: ProjectManifest = { ...manifest, ...declared };
    const settings = { ...(manifest?.settings ?? {}), ...(declared.settings ?? {}) };
    const name =
      (typeof fields.name === "string" && fields.name) ||
      (found.path ? (found.path.split("/").pop() ?? "") : mount.title);
    return {
      uri,
      name,
      declared: !!found.declared,
      ...(manifest ? { manifest } : {}),
      ...(manifest && found.damaged ? { damaged: true } : {}),
      ...(await this.#describe(mount, found, fields, caller)),
      settings,
    };
  }

  async list(options: { caller?: string; under?: string } = {}): Promise<ProjectData[]> {
    const under = options.under?.replace(/\/+$/, "");
    const out: ProjectData[] = [];
    for (const mount of this.#ws.mounts()) {
      let found: Found[];
      try {
        found = await this.found(mount);
      } catch (e) {
        console.warn(`system.files: projects of ${mount.root} not found:`, e);
        continue;
      }
      for (const p of found) {
        const info = await this.#info(mount, p, options.caller);
        if (info && (!under || info.uri === under || info.uri.startsWith(`${under}/`)))
          out.push(info);
      }
    }
    return out.sort((a, b) => a.uri.localeCompare(b.uri));
  }

  async of(uri: string, options: { caller?: string } = {}) {
    const resource = this.#ws.resource(uri.replace(/\/+$/, ""));
    const mount = resource.mount;
    const path = resource.path;
    const holder = (await this.found(mount)).find(
      (p) => p.path === "" || p.path === path || path.startsWith(`${p.path}/`),
    );
    return holder ? this.#info(mount, holder, options.caller) : undefined;
  }
}

/** Proposes to the owner the fragments the projects miss (ADR 10: nothing is installed here). */
async function propose(runtime: CommandScope["runtime"], projects: ProjectData[]) {
  for (const p of projects)
    if (p.missing.length)
      await runtime.proposeInstall(p.missing, { reason: p.uri }).catch((e) => {
        console.warn(`system.files: proposing ${p.missing.join(", ")} failed:`, e);
      });
}

/** Changes the manifests of a workspace's projects, each file by one change at a time. */
function manifests(ws: Workspace, finder: Finder): ProjectManifestsApi {
  const writing = new Map<string, Promise<unknown>>();
  const write: ProjectManifestsApi["update"] = async (uri, change, options = {}) => {
    const project = await finder.of(uri, options);
    if (project?.uri !== uri.replace(/\/+$/, "")) return "not-a-project";
    const target = ws.resource(`${project.uri}/${MANIFEST}`);
    ws.require(Access).assert(target.uri, "write", options);
    const { files } = target.mount.require(ProjectFiles);
    const text = await tryReadText(files, `/${target.path}`);
    let manifest: unknown = {};
    try {
      if (text !== undefined) manifest = JSON.parse(text);
    } catch {
      return "bad-manifest";
    }
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return "bad-manifest";
    const next = `${JSON.stringify(change(manifest as ProjectManifest), null, 2)}\n`;
    if (next === text) return undefined;
    await writeText(files, `/${target.path}`, next);
    target.changed();
    return undefined;
  };
  return {
    update(uri, change, options) {
      const before = writing.get(uri) ?? Promise.resolve();
      const done = before.then(() => write(uri, change, options));
      writing.set(
        uri,
        done.catch(() => {}),
      );
      return done;
    },
  };
}

/** The folder a command acts on: its `uri`, else the selection's first. */
async function folderOf(ctx: Ctx, uri: string | undefined) {
  const picked = uri ?? (await ctx.workspace.getFor(FileSelection, ctx.caller)?.selection())?.[0];
  if (!picked) return fail(OpenAsProject, "no-folder", {});
  return picked.replace(/\/+$/, "");
}

export const projects = (describe?: Describe, suggest?: SuggestNatures) => {
  // one finder per workspace (the contributions are data, shared by every runtime of the host)
  const finders = new WeakMap<Workspace, Finder>();
  const finderOf = (ws: Workspace) => {
    let finder = finders.get(ws);
    if (!finder) {
      finder = new Finder(ws, describe);
      finders.set(ws, finder);
    }
    return finder;
  };
  return [
    provide(ProjectsToken, { level: "workspace", create: (ws) => finderOf(ws) }),
    provide(ProjectManifests, {
      level: "workspace",
      create: (ws) => manifests(ws, finderOf(ws)),
    }),
    // the project scope (ADR 7): a resource's settings are its project's, over its mount's
    provide(Settings, {
      level: "resource",
      create: (resource) => {
        const outer = () => resource.mount.require(Settings);
        const own = async (key: string) => {
          // a storage that cannot be scanned now (a page's, not connected) has no project scope
          const project = await finderOf(resource.workspace)
            .of(resource.uri)
            .catch(() => undefined);
          return project && Object.hasOwn(project.settings, key)
            ? { value: project.settings[key] }
            : undefined;
        };
        const settings: SettingsApi = {
          async resolve(key) {
            const hit = await own(key);
            return hit ? { value: hit.value, from: "project" } : outer().resolve(key);
          },
          get: async (key) => (await settings.resolve(key)).value,
          // the manifest is a file a person edits: other scopes are set where they are
          set: (key, value, scope, options) => outer().set(key, value, scope, options),
          async inspect(key) {
            const hit = await own(key);
            return { ...(await outer().inspect(key)), ...(hit ? { project: hit.value } : {}) };
          },
        };
        return settings;
      },
    }),
    command(Projects, async ({ workspace, caller, runtime }, { under }) => {
      const projects = await finderOf(workspace).list({ caller, under });
      await propose(runtime, projects);
      return { projects };
    }),
    command(
      ProjectOf,
      refusing(ProjectOf, async (ctx, { uri }) => {
        const { workspace, caller, runtime } = ctx;
        ctx.get(Access).assert(uri, "read", ctx);
        resourceAt(workspace, uri);
        const project = await finderOf(workspace).of(uri, { caller });
        if (project) await propose(runtime, [project]);
        return project ? { project } : {};
      }),
    ),
    command(
      SetNatures,
      refusing(SetNatures, async (ctx, { uri, natures }) => {
        const { workspace, caller, runtime } = ctx;
        const folder = uri.replace(/\/+$/, "");
        resourceAt(workspace, folder);
        const finder = finderOf(workspace);
        const as = caller ? { caller } : {};
        const project = await finder.of(folder, as);
        if (project?.uri !== folder) return fail(SetNatures, "not-a-project", {});
        const declared = workspace
          .declaredProjects()
          .find((d) => plainUri(String(d.path ?? "").replace(/\/+$/, "")) === plainUri(folder));
        if (declared?.natures !== undefined) return fail(SetNatures, "declared", {});
        const refused = await workspace
          .require(ProjectManifests)
          .update(folder, (manifest) => withNatures(manifest, natures), as);
        if (refused) return fail(SetNatures, refused, {});
        const now = (await finder.of(folder, as)) ?? project;
        await propose(runtime, [now]);
        return { project: now };
      }),
    ),
    command(
      OpenAsProject,
      refusing(OpenAsProject, (ctx, args) =>
        openAsProject(ctx, args, finderOf(ctx.workspace), suggest),
      ),
      // the explorer's context menu, on folders and mounts
      {
        menu: {
          menu: "system.explorer/context",
          group: "project",
          when: ["directory", "mount"],
        },
      },
    ),
  ];
};

/** The natures detected in a folder, to suggest (natures.ts). */
export type SuggestNatures = (at: Acting, folder: string) => Promise<string[]>;

async function openAsProject(
  ctx: Ctx,
  args: { uri?: string; name?: string; natures?: string[] },
  finder: Finder,
  suggest?: SuggestNatures,
): Promise<{ project: ProjectData } | { cancelled: true }> {
  const { caller } = ctx;
  const uri = await folderOf(ctx, args.uri);
  const folder = locate(ctx, uri);
  if ((await kindOf(folder)) !== "directory") return fail(OpenAsProject, "not-a-folder", { uri });
  // projects do not nest, whoever asks: checked over every project, named only when the caller
  // sees it (a hidden path is absent, never named: the access ADR)
  const holder = await finder.of(uri);
  if (holder) {
    const seen = caller ? await finder.of(uri, { caller }) : holder;
    if (seen?.uri === uri) return fail(OpenAsProject, "already-a-project", { uri });
    return seen
      ? fail(OpenAsProject, "inside-a-project", { uri, project: seen.uri })
      : fail(OpenAsProject, "not-here", { uri });
  }
  const inner = await finder.list({ under: uri });
  if (inner.length) {
    const seen = caller ? await finder.list({ under: uri, caller }) : inner;
    return seen[0]
      ? fail(OpenAsProject, "holds-a-project", { uri, project: seen[0].uri })
      : fail(OpenAsProject, "not-here", { uri });
  }
  const manifestUri = `${folder.uri}/${MANIFEST}`;
  ctx.get(Access).assert(manifestUri, "write", ctx);
  let { name, natures } = args;
  if (name === undefined) {
    const suggested = natures ?? (await suggest?.(ctx, uri)) ?? [];
    const answer = await ask(ctx, {
      title: await ctx.t("openAsProject.title", "Open as Project"),
      message: await ctx.t(
        "openAsProject.message",
        "{uri} becomes a project: its configuration goes to {manifest}.",
        { uri, manifest: MANIFEST },
      ),
      inputs: [
        { name: "name", label: await ctx.t("dialog.name", "Name"), value: folder.name },
        ...suggested.map((n) => ({
          name: `nature:${n}`,
          label: n,
          type: "checkbox" as const,
          value: true,
        })),
      ],
      choices: [
        {
          id: "ok",
          label: await ctx.t("openAsProject.do", "Open as Project"),
          variant: "primary",
        },
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice === "cancel") return { cancelled: true };
    name = String(answer.values.name ?? "").trim() || folder.name;
    natures = suggested.filter((n) => answer.values[`nature:${n}`] !== false);
  }
  const manifest: ProjectManifest = { name, ...(natures?.length ? { natures } : {}) };
  const target = locate(ctx, manifestUri);
  await writeText(target.files, target.path, `${JSON.stringify(manifest, null, 2)}\n`);
  target.resource.changed();
  const project = await finder.of(uri, { caller });
  if (!project) throw new Error(`${uri}: the project was written but is not seen`);
  return { project };
}
