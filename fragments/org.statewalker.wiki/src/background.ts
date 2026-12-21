// The wiki's background re-index (statewalker-platform#323, statewalker/statewalker-root#883): what
// its runtime half hears once the app runtime assembled its workspace (`Fragment.start`).
//
// - The change stream (`ProjectChanges`): a change under a wiki (a top-level folder of a mount,
//   but dot folders) marks that wiki. Marked wikis are indexed by one job (the Workflow
//   `REINDEX_FLOW`, workflow.ts), one at a time: changes that come while a job runs wait for it to
//   end, then one job takes them all.
// - The instance's events: a step of that job asks for one wiki; the runtime half brings its part
//   of the search index up to date (the search fragment's `reindex` under the wiki's folder) and
//   answers the step (server.ts `indexed`).
//
// Who starts it: the runtime itself, never a member. A change batch names no author, and the
// index is the runtime's: it reads every file as the runtime, and each search filters what it
// answers per caller (`access.check`, as the search fragment does). So the job is the runtime's
// own work (starter ""): the Jobs views show it to admins (the owner) only, as its log names the
// wikis, and nobody is notified when it ends. A host that runs no Workflows indexes the wikis here
// directly, as the job would.

import {
  type CommandScope,
  type Ctx,
  type FragmentLink,
  fillParams,
  Jobs,
  jobEnded,
  Texts,
  type Workspace,
} from "@statewalker/core.kernel";
import { ProjectChanges, ProjectFiles } from "@statewalker/system.files/api";
import { ID, type IndexReport, WikiStore } from "./api.js";
import { isIndexRequest } from "./events.js";
import { refresh, type WikiRef } from "./indexer.js";

const trim = (uri: string) => uri.replace(/\/+$/, "");

/** The wiki `uri` is in (its folder's URI), or undefined: outside every wiki. A top-level entry
 * itself is a wiki when it is a folder, or when it is gone and named as a folder is (no
 * extension): a wiki deleted. */
export async function wikiOf(workspace: Workspace, uri: string): Promise<string | undefined> {
  for (const mount of workspace.mounts()) {
    const root = trim(mount.root);
    if (!uri.startsWith(`${root}/`)) continue;
    const rest = uri.slice(root.length + 1);
    const top = rest.split("/")[0] ?? "";
    if (!top || top.startsWith(".")) return undefined;
    if (rest.includes("/")) return `${root}/${top}`;
    const stats = await mount
      .get(ProjectFiles)
      ?.files.stats(`/${top}`)
      .catch(() => undefined);
    if (stats ? stats.kind === "directory" : !/\.[^.]+$/.test(top)) return `${root}/${top}`;
    return undefined;
  }
  return undefined;
}

const refOf = (uri: string): WikiRef => {
  const id = uri.replace(/^resource:\/\//, "");
  return { id, uri, title: id.split("/").pop() ?? id };
};

/** Indexes one wiki as the runtime: its report, or why it failed. */
async function indexOne(scope: CommandScope, wiki: string): Promise<IndexReport | Failed> {
  try {
    return await refresh(scope, refOf(wiki));
  } catch (e) {
    return { id: refOf(wiki).id, error: e instanceof Error ? e.message : String(e) };
  }
}
type Failed = { id: string; error: string };

export function start(scope: Ctx, f: FragmentLink): (() => void) | undefined {
  const { workspace } = scope;
  if (!workspace.registry.has(ProjectChanges.id)) return undefined;
  // the runtime's own work: its adapter, reached from the start's context, acts as the runtime
  const store = scope.get(WikiStore);
  /** The wikis changed since the last job took them. */
  const marked = new Set<string>();
  /** The job running now (its id once started), and the jobs that ended before their start
   * answered. */
  let running: { id?: string } | undefined;
  const ended = new Set<string>();
  let stopped = false;

  /** Whether the running job has ended though no end was heard (its last report lost on its way
   * to the index): the index reads it back from the job's instance. */
  const endedUnheard = async (): Promise<boolean> => {
    const id = running?.id;
    if (!id || !workspace.registry.has(Jobs.id)) return false;
    try {
      return jobEnded((await workspace.require(Jobs).get(id)).status);
    } catch {
      return false;
    }
  };
  const next = async () => {
    if (stopped || !marked.size) return;
    if (running && (await endedUnheard()) && running) running = undefined;
    if (running) return;
    const wikis = [...marked].sort();
    marked.clear();
    const current: { id?: string } = {};
    running = current;
    try {
      const params = { wikis: wikis.map((w) => refOf(w).id).join(", ") };
      const texts = workspace.get(Texts);
      const title = texts
        ? (await texts.translator(ID))("job.reindex", "Index {wikis}", params)
        : fillParams("Index {wikis}", params);
      current.id = await store.startReindex(title, { wikis });
      if (ended.delete(current.id)) done(current);
    } catch (e) {
      // no Workflows here: the same work, without a job
      if (!/runs no Workflows/.test(String((e as Error)?.message)))
        console.error(`${ID}: a re-index job did not start:`, e);
      for (const wiki of wikis) {
        const r = await indexOne(scope, wiki);
        if ("error" in r) console.error(`${ID}: ${r.id} was not indexed: ${r.error}`);
      }
      done(current);
    }
  };
  const done = (job: { id?: string }) => {
    if (running !== job) return;
    running = undefined;
    void next();
  };

  const offChanges = workspace.require(ProjectChanges).subscribe((batch) => {
    void (async () => {
      for (const uri of batch.uris) {
        const wiki = await wikiOf(workspace, uri);
        if (wiki) marked.add(wiki);
      }
      await next();
    })().catch((e) => console.error(`${ID}: a change was not heard:`, e));
  });
  const offJobs = workspace.registry.has(Jobs.id)
    ? workspace.require(Jobs).onChange(({ job, ended: end }) => {
        if (!end || job.fragment !== ID) return;
        if (running?.id === job.id) done(running);
        else if (running && !running.id) ended.add(job.id);
      })
    : () => {};
  const offSteps = f.on((event) => {
    if (!isIndexRequest(event)) return;
    void (async () => {
      const report = await indexOne(scope, event.wiki);
      await store.indexed(event.job, event.step, report);
    })().catch((e) => console.error(`${ID}: job ${event.job} was not answered:`, e));
  });
  return () => {
    stopped = true;
    offChanges();
    offJobs();
    offSteps();
  };
}
