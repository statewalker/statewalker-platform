// A project's page (statewalker/statewalker-root#1143, points 4, 6 and 14): the script of the
// manifest's trigger `"on": "http"` answers its requests, a function from `Request` to `Response`. A
// member opens it in the preview (`PreviewSource`), whose page passes each request to this fragment's
// server part as that member. The runtime has refused by then who may not read the project or the
// script; the server part asks here which script answers now.

import { type Ctx, childUri, type ProjectManifest, Projects } from "@statewalker/core.sdk";
import type { PreviewPage, PreviewSourceSpec } from "@statewalker/fragment.preview/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type Limits } from "./api.js";
import { scriptProjects } from "./commands.js";
import { limits } from "./following.js";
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

/** Which script answers the requests of a project, and within what limits. */
export interface Answering {
  file: string;
  limits: Limits;
}

/** What the server part asks: who answers for the project at `uri`; null for a project with no page. */
export async function answering(ctx: Ctx, uri: string): Promise<Answering | null> {
  const project = (await scriptProjects(ctx)).find((p) => p.uri === uri);
  const own = project && (await ctx.workspace.requireFor(Projects, undefined).of(uri));
  const file = pageOf(own?.manifest);
  return file ? { file, limits: await limits(ctx) } : null;
}

/** The preview's source: the page of a project with scripts. */
export const previewSource = (ctx: Pick<Ctx, "workspace">): PreviewSourceSpec => ({
  async page({ uri, natures }): Promise<PreviewPage | undefined> {
    if (!natures.includes(ID)) return undefined;
    const { workspace } = ctx;
    const file = pageOf((await workspace.requireFor(Projects, undefined).of(uri))?.manifest);
    if (!file) return undefined;
    const {
      host,
      version = "",
      files,
      waits,
    } = await workspace.requireFor(Building, undefined).state(uri);
    const t = await workspace.require(L10n).translator(ID);
    const why =
      host !== "on"
        ? (`host.${host}` as const)
        : !version
          ? waits
            ? "versions.newer"
            : "page.notbuilt"
          : files.includes(file)
            ? undefined
            : "page.noscript";
    return {
      file: childUri(uri, file),
      version,
      ...(why && { problem: t(why, TEXTS[why], { file }) }),
    };
  },
});
