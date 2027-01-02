// The runtime half's side of a project's Worker: what `wrangler.json` and the build make of it, read
// as the runtime, kept until one of those files changes; its static files; and the preview's source.

import {
  Access,
  childUri,
  type ProjectData,
  Projects,
  pathIn,
  type Workspace,
} from "@statewalker/core.sdk";
import { outputFolder, type Problem, ProblemsChanged } from "@statewalker/fragment.build/api";
import { ID as BUNDLE, type BundleConfig } from "@statewalker/fragment.build-bundle/api";
import { bundleName, WRANGLER_FILES } from "@statewalker/fragment.build-bundle/wrangler";
import { PageChanged, type PreviewPage } from "@statewalker/fragment.preview/api";
import { typeOf } from "@statewalker/fragment.preview/pages";
import { BUILT_NATURE } from "@statewalker/fragment.scripts/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type WhyNot, Workers } from "./api.js";
import type { WorkerVersion } from "./server.js";
import type { Answered } from "./shim.js";
import { devVars, type Read, readConfig } from "./wrangler.js";

/** The secrets of a Worker that runs here, beside `wrangler.json`, as wrangler reads them. */
const SECRETS = ".dev.vars";
/** The bundle of a release, and the names of the variables and secrets its project had (src/releases.ts). */
export const BUNDLE_FILE = ".project/worker.js";
export const SECRETS_FILE = ".project/worker.secrets.json";

/** A project's Worker, as its files are now. */
export interface Site extends Read {
  /** The settings' file, a path in the project, and its text. */
  file: string;
  text: string;
  /** Those of `.dev.vars`. */
  secrets?: Record<string, string>;
  /** Of a release: the names of the variables and secrets its project had. */
  unset?: string[];
  /** The bundle, in the project. */
  bundle?: string;
  /** Once it is built. */
  version?: WorkerVersion;
}

/** The bytes of a file by its URI, read as the runtime; undefined for none. */
async function bytesOf(workspace: Workspace, uri: string): Promise<Uint8Array | undefined> {
  const { mount, path } = workspace.resource(uri);
  const { files } = mount.require(ProjectFiles);
  if ((await files.stats(path).catch(() => undefined))?.kind !== "file") return undefined;
  const chunks: BlobPart[] = [];
  for await (const chunk of files.read(path)) chunks.push(chunk as BlobPart);
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
const textOf = async (workspace: Workspace, uri: string) => {
  const bytes = await bytesOf(workspace, uri);
  return bytes && new TextDecoder().decode(bytes);
};

/** What tells one version of a Worker from another. */
async function hashOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest).subarray(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const outputOf = (project: ProjectData): string | undefined => {
  try {
    return outputFolder(project);
  } catch {
    return undefined;
  }
};

async function read(workspace: Workspace, { uri }: ProjectData): Promise<Site | undefined> {
  const text = (file: string) => textOf(workspace, childUri(uri, file));
  let file: string | undefined;
  let settings: string | undefined;
  for (const name of WRANGLER_FILES) {
    settings = await text(name);
    file = name;
    if (settings !== undefined) break;
  }
  if (settings === undefined || !file) return undefined;
  const its = readConfig(settings);
  const { config } = its;
  // one that only serves files has no Worker
  const at = { file, text: settings };
  if (!config) return its.error ? { ...its, ...at } : undefined;
  const own = await workspace.requireFor(Projects, undefined).of(uri);
  const output = own && outputOf(own);
  if (!output) return { ...its, ...at };
  const builders = (own.manifest?.builders ?? []) as ({ id?: string } & BundleConfig)[];
  const built = builders.find(({ id }) => id === BUNDLE);
  const released = own.natures.includes(BUILT_NATURE);
  const bundle = released
    ? BUNDLE_FILE
    : `${output}/${built?.out ?? bundleName(built?.entry ?? config.main)}`;
  const code = await text(bundle);
  if (code === undefined) return { ...its, ...at, bundle };
  const map = (await text(`${bundle}.map`)) ?? "";
  const secrets = devVars((await text(SECRETS)) ?? "");
  const names = released ? await text(SECRETS_FILE) : undefined;
  const vars = { ...config.vars, ...secrets };
  const whole = { code, map, config: { ...config, vars } };
  return {
    ...its,
    ...at,
    bundle,
    secrets,
    ...(names && { unset: JSON.parse(names) as string[] }),
    version: { ...whole, version: await hashOf(JSON.stringify(whole)) },
  };
}

/** What was read of each project, by its folder. */
const kept = new WeakMap<Workspace, Map<string, Promise<Site | undefined>>>();

/** The project's Worker; undefined for a project without one. `fresh`: read again, by who knows that
 * its files changed just now. */
export function siteOf(
  workspace: Workspace,
  project: ProjectData,
  fresh = false,
): Promise<Site | undefined> {
  const all = kept.get(workspace) ?? new Map();
  kept.set(workspace, all);
  let its = fresh ? undefined : all.get(project.uri);
  if (!its) {
    const reading = read(workspace, project);
    its = reading;
    all.set(project.uri, reading);
    reading.catch(() => {
      if (all.get(project.uri) === reading) all.delete(project.uri);
    });
  }
  return its;
}

/** Reads a project again once a file that its Worker is made of changed, and tells the open previews
 * and the Problems views. */
export function followFiles(workspace: Workspace): () => void {
  const told = new Map<string, ReturnType<typeof setTimeout>>();
  const tell = (project: string) => {
    clearTimeout(told.get(project));
    // the bundle and its source map come one after the other
    told.set(
      project,
      setTimeout(() => {
        told.delete(project);
        workspace.publish(PageChanged, { project });
        workspace.publish(ProblemsChanged, { project });
      }, 50),
    );
  };
  const stop = workspace.onChange((uri) => {
    const all = kept.get(workspace);
    const settings = /^(.*)\/(?:wrangler\.jsonc?|\.dev\.vars|\.project\/manifest\.json)$/.exec(uri);
    if (settings?.[1]) {
      all?.delete(settings[1]);
      tell(settings[1]);
      return;
    }
    for (const [project, reading] of all ?? []) {
      const path = uri === project ? "" : pathIn(project, uri);
      if (path === undefined) continue;
      void reading
        .catch(() => undefined)
        .then((site) => {
          // the file, or a folder it is in
          const { bundle } = site ?? {};
          const its = bundle && (path === bundle || path === `${bundle}.map`);
          if (!its && path && !bundle?.startsWith(`${path}/`)) return;
          if (all?.get(project) === reading) all.delete(project);
          tell(project);
        });
    }
  });
  return () => {
    stop();
    for (const timer of told.values()) clearTimeout(timer);
    kept.delete(workspace);
  };
}

const TEXTS: Record<WhyNot, string> = {
  "host-off":
    "The Workers of projects are off on this server: its operator turns them on with STATEWALKER_SCRIPTS=on",
  "host-none": "This host can't run the Worker of a project",
  "bad-config": "{file}: {error}",
  "not-built": "The Worker is not built yet, or its build failed: see Problems",
};

/** Why the Worker does not run, by its reason and in words; undefined for one that does. */
export async function whyNot(
  workspace: Workspace,
  site: Site,
): Promise<{ why: WhyNot; problem: string } | undefined> {
  const host = await workspace.requireFor(Workers, undefined).host();
  const why: WhyNot | undefined =
    host !== "on"
      ? `host-${host}`
      : site.error
        ? "bad-config"
        : site.version
          ? undefined
          : "not-built";
  if (!why) return undefined;
  const t = await workspace.require(L10n).translator(ID);
  return {
    why,
    problem: t(`why.${why}`, TEXTS[why], { file: site.file, error: site.error ?? "" }),
  };
}

/** The variables and secrets that a release's project had and that are not set there. */
export const unsetOf = ({ unset = [], config }: Site, set: readonly { name: string }[]) =>
  unset.filter((name) => !(name in (config?.vars ?? {})) && !set.some((v) => v.name === name));

/** How often the data of each Worker was erased. */
const erased = new WeakMap<Workspace, Map<string, number>>();
/** The data of the Worker at `project` was erased: the open previews load its page again. */
export function startsAnew(workspace: Workspace, project: string): void {
  const all = erased.get(workspace) ?? new Map<string, number>();
  erased.set(workspace, all.set(project, (all.get(project) ?? 0) + 1));
  workspace.publish(PageChanged, { project });
}

/** The preview's page of a project with a Worker. */
export async function pageOf(
  workspace: Workspace,
  project: ProjectData,
): Promise<PreviewPage | undefined> {
  const site = await siteOf(workspace, project);
  if (!site) return undefined;
  const not = await whyNot(workspace, site);
  const times = erased.get(workspace)?.get(project.uri);
  return {
    file: childUri(project.uri, site.config?.main ?? site.file),
    version: [site.version?.version ?? "", ...(times ? [times] : [])].join("."),
    ...(not && { problem: not.problem }),
  };
}

/** What is wrong with the settings, what of them is not here, and what the Worker threw where. */
export async function problemsOf(workspace: Workspace, uri: string): Promise<Problem[]> {
  const project = await workspace.requireFor(Projects, undefined).of(uri);
  const site = project && (await siteOf(workspace, project));
  if (!site) return [];
  const t = await workspace.require(L10n).translator(ID);
  const own = { builder: ID, path: site.file };
  const failing = site.version
    ? await (await workspace.requireFor(Workers, undefined).of(uri)).failing(site.version.version)
    : [];
  return [
    ...(site.error ? [{ ...own, severity: "error" as const, message: site.error }] : []),
    ...site.missing.map((what) => ({
      ...own,
      severity: "warning" as const,
      message: t("problem.missing", "{what} has no effect here", { what }),
    })),
    ...failing.map(({ path = "", line, text }) => ({
      builder: ID,
      path,
      ...(line !== undefined && { line }),
      severity: "error" as const,
      message: text,
    })),
  ];
}

/** The static file of the project at `uri` that `url` asks for, as Cloudflare finds it: a file of the
 * folder of `assets`, "/a" also `a.html` and `a/index.html`. `html`: a page is asked for. */
export async function assetAt(
  workspace: Workspace,
  uri: string,
  url: string,
  html: boolean,
): Promise<Answered | null> {
  const project = await workspace.requireFor(Projects, undefined).of(uri);
  const assets = project && (await siteOf(workspace, project))?.config?.assets;
  if (!assets) return null;
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const parts = path.split("/").filter(Boolean);
  // nor what is hidden: `.git`, `.dev.vars`
  if (parts.some((part) => part.startsWith(".") || part.includes("\\"))) return null;
  const at = parts.join("/");
  const tries = [
    ...(at && !path.endsWith("/") ? [at, `${at}.html`] : []),
    `${at && `${at}/`}index.html`,
    ...(assets.singlePage && html ? ["index.html"] : []),
  ];
  const folder = childUri(uri, assets.directory);
  const access = workspace.registry.has(Access.id) ? workspace.require(Access) : undefined;
  for (const its of tries) {
    const file = childUri(folder, its);
    // a file that is hidden from some who see the project is not shown to them by its Worker
    if (access?.hides?.(file, uri)) continue;
    const body = await bytesOf(workspace, file);
    if (body) return { status: 200, headers: [["content-type", typeOf(its)]], body };
  }
  return null;
}
