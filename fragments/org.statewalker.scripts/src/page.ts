// A project's page (statewalker/statewalker-root#1143, points 4, 6 and 14): the script of the
// manifest's trigger `"on": "http"` answers its requests, a function from `Request` to `Response`. A
// member opens it in the preview (`PreviewSource`), whose page passes each request to this fragment's
// server part as that member. The runtime has refused by then who may not read the project or the
// script; the server part asks here which script answers now.

import {
  type Ctx,
  childUri,
  type ProjectManifest,
  Projects,
  type Workspace,
} from "@statewalker/core.sdk";
import type { Problem } from "@statewalker/fragment.build/api";
import type { PreviewPage, PreviewSourceSpec } from "@statewalker/fragment.preview/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type Limits } from "./api.js";
import { hasScripts, scriptProjects } from "./commands.js";
import { limits } from "./following.js";
import { madeBy } from "./loaders.js";
import { entriesOf } from "./schedules.js";
import { Building } from "./scripts.js";
import { TEXTS } from "./texts.js";

/** The script that answers a project's requests, as its manifest says: the first of them. */
export function pageOf(manifest: ProjectManifest | undefined): string | undefined {
  const { file } = entriesOf(manifest).find((t) => t.on === "http") ?? {};
  return typeof file === "string" && file ? file : undefined;
}

/** `manifest` with `file` answering the requests, or nothing; the rest stays. */
export function withPage(manifest: ProjectManifest, file: string | undefined): ProjectManifest {
  const others = entriesOf(manifest).filter((t) => t.on !== "http");
  const triggers = file ? [...others, { file, on: "http" }] : others;
  return { ...manifest, scripts: { ...(manifest.scripts as object | undefined), triggers } };
}

/** Which script answers a request of a project's page, and within what limits. */
export interface Answering {
  file: string;
  /** It makes a data file, which is the answer. */
  makes?: true;
  /** Who asks is a visitor with no account: why it failed is not theirs to know. */
  visitor?: true;
  limits: Limits;
}

/** What answers a visitor of the project at `uri`: its page, or the script that makes the data file
 * the request names. `files`: its scripts in use. */
export async function answeringVisitor(
  ctx: Ctx,
  uri: string,
  files: readonly string[],
  { url, method }: { url: string; method: string },
): Promise<Answering | undefined> {
  const of = async (file: string, makes: boolean): Promise<Answering> => ({
    file,
    ...(makes && { makes: true as const }),
    visitor: true,
    limits: await limits(ctx),
  });
  if (method === "GET" || method === "HEAD") {
    let path = "";
    try {
      path = decodeURIComponent(new URL(url).pathname).slice(1);
    } catch {
      // no name of a file
    }
    // the first by name of those that make one file
    const maker = files.find((file) => madeBy(file) === path);
    if (maker) return of(maker, true);
  }
  const file = pageOf((await ctx.workspace.requireFor(Projects, undefined).of(uri))?.manifest);
  return file && files.includes(file) ? of(file, false) : undefined;
}

/** What the server part asks: whether the script `file` answers for the project at `uri`, as its page
 * or with the data file it makes; null for one that does not. */
export async function answering(ctx: Ctx, uri: string, file: string): Promise<Answering | null> {
  const project = (await scriptProjects(ctx)).find((p) => p.uri === uri);
  if (!project) return null;
  const own = await ctx.workspace.requireFor(Projects, undefined).of(uri);
  if (pageOf(own?.manifest) === file) return { file, limits: await limits(ctx) };
  return madeBy(file) ? { file, makes: true, limits: await limits(ctx) } : null;
}

/** The scripts of the project at `uri` whose data file was not made, for the Problems view. */
export async function notMade(workspace: Workspace, uri: string): Promise<Problem[]> {
  const project = await workspace.requireFor(Projects, undefined).of(uri);
  if (!project?.natures.includes(ID)) return [];
  const failing = await workspace.requireFor(Building, undefined).notMade(uri);
  return failing.map(({ file, message, path, line }) => ({
    builder: ID,
    path: path ?? file,
    ...(line !== undefined && { line }),
    severity: "error" as const,
    message: `${madeBy(file)} was not made: ${message}`,
  }));
}

/** The preview's source: the page of a project with scripts. */
export const previewSource = (ctx: Pick<Ctx, "workspace">): PreviewSourceSpec => ({
  async page(project): Promise<PreviewPage | undefined> {
    if (!hasScripts(project)) return undefined;
    const { uri } = project;
    const { workspace } = ctx;
    const file = pageOf((await workspace.requireFor(Projects, undefined).of(uri))?.manifest);
    const {
      host,
      version: used = "",
      files,
      made: data,
      waits,
    } = await workspace.requireFor(Building, undefined).state(uri);
    // the page is another one too once a file that its data is made of changed
    const moved = Math.max(0, ...Object.values(data).map((made) => made.moved ?? 0));
    const version = moved ? `${used}+${moved}` : used;
    // the first by name of those that make one file
    const makers = files.flatMap((path) => {
      const made = madeBy(path);
      return made ? [[made, childUri(uri, path)] as const] : [];
    });
    const made = Object.fromEntries(makers.reverse());
    if (!file) return makers.length ? { files: made, version } : undefined;
    const t = await workspace.require(L10n).translator(ID);
    const why =
      host !== "on"
        ? (`host.${host}` as const)
        : !used
          ? waits
            ? "versions.newer"
            : "page.notbuilt"
          : files.includes(file)
            ? undefined
            : "page.noscript";
    return {
      file: childUri(uri, file),
      files: made,
      version,
      ...(why && { problem: t(why, TEXTS[why], { file }) }),
      ...(why === "page.notbuilt" && { unbuilt: true }),
    };
  },
});
