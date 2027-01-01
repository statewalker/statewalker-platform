// All the sites of the workspace, each with its most urgent state: for the Sites view and the
// `list` command, as whoever asks may see and change them.

import { Projects, plainUri, type ResourceAccess, type Workspace } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { SiteInfo, SiteStanding } from "./api.js";
import { CONTENTS, REPORT } from "./contents.js";
import { addressOf, type SitePlace, siteAt, sitesIn, textAt } from "./corpus.js";
import { sitesOf } from "./sites.js";

/** Whom it is for: what they may do at a URI, and whether a job is theirs to stop. */
export interface Asker {
  may(uri: string): ResourceAccess;
  stops(starter: string): boolean;
}

export interface SiteLine extends SiteInfo {
  /** The page written now, and its number. */
  page?: string;
  at?: number;
  /** The job that works on it, when they may stop it. */
  job?: string;
  /** Its verification report, when there is one. */
  report?: string;
  writable: boolean;
}

/** The projects whose sites are listed; the mounts, which may hold a site outside any. */
async function roots(ws: Workspace): Promise<string[]> {
  const projects = ws.registry.has(Projects.id) ? await ws.require(Projects).list({}) : [];
  const all = [...projects.map((p) => plainUri(p.uri)), ...ws.storages().map((m) => m.root)];
  return [...new Set(all.map((uri) => uri.replace(/\/+$/, "")))];
}

/** The sites among a project's own folders, where a new one goes: seen before any file is read. */
async function sitesOnTop(ws: Workspace, root: string): Promise<SitePlace[]> {
  const { mount, path } = ws.resource(addressOf(root));
  const files = mount.get(ProjectFiles)?.files;
  if (!files) return [];
  const folders: string[] = [];
  for await (const { name, kind } of files.list(`/${path}`))
    if (kind === "directory" && !name.startsWith(".")) folders.push(name);
  const found = await Promise.all(
    folders.map((name) => siteAt(ws, addressOf(`${root}/${name}`)).catch(() => undefined)),
  );
  return found.flatMap((site) => site ?? []);
}

/** The sites written here once, those at the top of a project, and those among the files the
 * chain read. */
export async function allSites(ws: Workspace): Promise<SitePlace[]> {
  const [known, ...found] = await Promise.all([
    sitesOf(ws).known(),
    ...(await roots(ws)).flatMap((root) => [
      sitesIn(ws, root).catch(() => []),
      sitesOnTop(ws, root).catch(() => []),
    ]),
  ]);
  const places = await Promise.all(
    known.map((uri) => siteAt(ws, addressOf(uri)).catch(() => undefined)),
  );
  const all = [...found.flat(), ...places.flatMap((site) => site ?? [])];
  return [...new Map(all.map((site) => [site.uri, site])).values()];
}

export async function overview(ws: Workspace, asker: Asker): Promise<SiteLine[]> {
  const seen = (await allSites(ws)).filter(
    (site) => asker.may(addressOf(`${site.uri}/${CONTENTS}`)) !== "hidden",
  );
  const lines = await Promise.all(seen.map((site) => lineOf(ws, site, asker)));
  return lines.sort((a, b) => a.title.localeCompare(b.title) || a.uri.localeCompare(b.uri));
}

export async function lineOf(ws: Workspace, site: SitePlace, asker: Asker): Promise<SiteLine> {
  const sites = sitesOf(ws);
  const [{ contents, pages }, job, { run }, report] = await Promise.all([
    sites.status(site),
    sites.active(site.uri),
    sites.state(site.uri),
    textAt(ws, `${site.uri}/${REPORT}`).catch(() => undefined),
  ]);
  const count = (...states: string[]) => pages.filter((p) => states.includes(p.state)).length;
  const failed = count("failed");
  const waiting = count("planned", "outdated");
  const measuring = !!job && (await sites.measuring.runs(site.uri, job.id));
  const checking = !!job && !measuring && (await sites.health.runs(site.uri, job.id));
  const state: SiteStanding = measuring
    ? "measuring"
    : checking
      ? "checking"
      : job
        ? "writing"
        : failed
          ? "failed"
          : contents.problems.length
            ? "problems"
            : waiting
              ? "waiting"
              : "current";
  const file = run && run.job === job?.id ? run.pages[run.at] : undefined;
  const page = contents.pages.find((p) => p.file === file)?.title;
  const uri = addressOf(`${site.uri}/${REPORT}`);
  return {
    uri: addressOf(site.uri),
    title: contents.title || site.name,
    state,
    pages: contents.pages.length,
    waiting,
    failed,
    ...(page && run && { page, at: run.at + 1 }),
    ...(job && asker.stops(job.starter) && { job: job.id }),
    ...(report !== undefined && asker.may(uri) !== "hidden" && { report: uri }),
    writable: ["write", "admin"].includes(asker.may(addressOf(site.uri))),
  };
}
