// A site as a project of notebooks (statewalker/statewalker-root#1181): its folder gets a manifest
// with the notebooks' builder (`org.statewalker.build-notebooks`), so its pages are built, seen in
// the preview and deployed as any notebook's. It is still written from the files of the project
// around it. The builder's menu follows the contents page; that page, the reports and the pages no
// longer in the contents are not built.

import { Projects, plainUri, type Workspace } from "@statewalker/core.sdk";
import { Builder } from "@statewalker/fragment.build/api";
import {
  FileContent,
  type ManifestRefusal,
  ProjectFiles,
  ProjectManifests,
} from "@statewalker/system.files/api";
import { type Contents, OWN } from "./contents.js";
import { addressOf, type SitePlace } from "./corpus.js";

/** The builder's id, and what is said to it here. Its package is not named: it asks data files of the
 * SQL tables, these the scripts, these the wiki, and the wiki the sites. */
const NOTEBOOKS = "org.statewalker.build-notebooks";
interface NotebooksConfig {
  title?: string;
  pages?: (string | { name: string; path: string })[];
  exclude?: string[];
}

type Entry = NotebooksConfig & { id: string; on?: boolean };
const isEntry = (entry: unknown): entry is Entry | string =>
  entry === NOTEBOOKS || (entry as Entry | undefined)?.id === NOTEBOOKS;

/** Whether something here builds notebooks. */
export const buildsNotebooks = (ws: Workspace) =>
  [...ws.registry.match(ws, Builder.id)].some((p) => p.source === NOTEBOOKS);

const projectAt = async (ws: Workspace, site: SitePlace) =>
  ws.registry.has(Projects.id)
    ? (await ws.require(Projects).list({})).find(
        (p) => plainUri(p.uri).replace(/\/+$/, "") === site.uri,
      )
    : undefined;

/** Whether the site is built as notebooks. */
export async function isNotebooks(ws: Workspace, site: SitePlace): Promise<boolean> {
  const entry = (await projectAt(ws, site))?.manifest?.builders?.find(isEntry);
  return typeof entry === "string" || (!!entry && entry.on !== false);
}

/** What the builder is told of the site. `written`: the files its state knows. */
async function configOf(
  ws: Workspace,
  site: SitePlace,
  contents: Contents,
  written: readonly string[],
  now: NotebooksConfig,
): Promise<NotebooksConfig> {
  const listed = contents.pages.map((p) => p.file);
  const own = OWN;
  const left = written.filter((file) => !listed.includes(file));
  const { mount, path } = ws.resource(addressOf(site.uri));
  const others: string[] = [];
  for await (const { name, kind } of mount.require(ProjectFiles).files.list(`/${path}`))
    if (kind === "file" && /\.(md|markdown)$/i.test(name) && !name.startsWith("."))
      if (![...listed, ...own, ...left].includes(name)) others.push(name);
  const ofSite = new Set([...own, ...written, ...listed].map((file) => `/${file}`));
  return {
    ...now,
    title: contents.title || site.name,
    pages: [
      ...contents.pages.map(({ title, file }) => ({ name: title, path: file })),
      // a person's own notebooks beside them
      ...others.sort(),
    ],
    exclude: [
      ...[...own, ...left].map((file) => `/${file}`),
      ...(now.exclude ?? []).filter((mask) => !ofSite.has(mask)),
    ],
  };
}

/** The files of the site's folder whose code may read its data: its pages, and a person's own
 * notebooks and modules beside them. */
export async function readersIn(ws: Workspace, site: SitePlace): Promise<string[]> {
  const { mount, path } = ws.resource(addressOf(site.uri));
  const folder = `/${path}`.replace(/\/+$/, "");
  const found: string[] = [];
  const look = async (within: string): Promise<void> => {
    for await (const { name, kind } of mount.require(ProjectFiles).files.list(folder + within)) {
      const file = `${within}/${name}`;
      if (name.startsWith(".") || SKIPPED.has(file) || name === "node_modules") continue;
      if (kind === "directory") await look(file);
      else if (/\.(md|markdown|html?|[cm]?[jt]sx?|sql)$/i.test(name)) found.push(file.slice(1));
    }
  };
  await look("");
  return found;
}
/** What is made here, and tells of the site. */
const SKIPPED = new Set(["/build", "/data", ...OWN.map((f) => `/${f}`)]);

/** Makes the site a project of notebooks, or brings its manifest up to date with its contents; for
 * `caller`, who may write there. */
export async function asNotebooks(
  ws: Workspace,
  site: SitePlace,
  contents: Contents,
  written: readonly string[],
  caller?: string,
): Promise<ManifestRefusal | undefined> {
  const project = await projectAt(ws, site);
  const now = project?.manifest?.builders?.find(isEntry);
  const { id: _, on: __, ...before } = typeof now === "object" ? now : { id: NOTEBOOKS };
  const entry = { id: NOTEBOOKS, ...(await configOf(ws, site, contents, written, before)) };
  if (JSON.stringify(entry) === JSON.stringify(now)) return undefined;
  if (project)
    return ws.require(ProjectManifests).update(
      project.uri,
      (manifest) => {
        const builders = manifest.builders ?? [];
        const at = builders.findIndex(isEntry);
        return { ...manifest, builders: at < 0 ? [...builders, entry] : builders.with(at, entry) };
      },
      caller ? { caller } : {},
    );
  const uri = addressOf(`${site.uri}/.project/manifest.json`);
  const file = ws.resource(uri).requireFor(FileContent, caller);
  // one that is there and makes no project is a person's to put right
  if (await file.exists()) return "bad-manifest";
  await file.write(`${JSON.stringify({ name: site.name, builders: [entry] }, null, 2)}\n`);
  return undefined;
}
