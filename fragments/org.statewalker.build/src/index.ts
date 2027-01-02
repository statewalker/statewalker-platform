// The build fragment (statewalker/statewalker-root#859; the projects ADR's decision 11): the
// build system builder fragments contribute to. Builds run on webrun-builder, incrementally and
// resumably, triggered by the project change stream; each builder's state is in its own
// instance; output goes to the manifest's output folder; problems show in the Problems view,
// progress through notifications and status. Each build runs as a job (statewalker/statewalker-
// root#882), one step per task, so it survives a host restart and shows in the Jobs views.
// Declared in the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1011): one adapter, the only gateway to its server part; its
// Workflow in that server part; one declaration per command; the Problems view reloaded by the
// typed change the builds announce. Its server part is the package's `./server` entry, imported
// here as a type only: the host pairs the halves (`withServer`, `fragmentPackage`).

import { adapter, defineFragment, Jobs, provide, setting, Views } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { NOTICE_CHOICES, NOTICES_GROUP } from "@statewalker/system.workbench/api";
import {
  BuildJobs,
  type BuildJobsApi,
  ID,
  Pages,
  PROBLEMS_PANEL,
  Products,
  type ProductsApi,
} from "./api.js";
import { instanceStorage } from "./builder.js";
import { buildsOf } from "./builds.js";
import { ChainStorage, type ChainStore, chainOf, productsOf, startedChain } from "./chain.js";
import { CHAIN } from "./chain-id.js";
import { commands } from "./commands.js";
import type { server } from "./server.js";
import { views } from "./views.js";
import type { BuildParams } from "./workflow.js";

export default defineFragment({
  id: ID,
  title: "Build",
  requires: [L10n, ProjectFiles, Views],
  // its client half: the Problems view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [PROBLEMS_PANEL] },
  // a build is a job (statewalker/statewalker-root#882): its Workflow "build", declared and
  // started by its server half (`./server`), its steps run here, in the runtime (builds.ts)
  // each as the job's starter (`caller`: theirs for that step), none for the runtime's own
  // (the chain's jobs, `CHAIN`, are the runtime's own: only it starts them)
  steps: {
    begin: ({ workspace, job, caller }, params: BuildParams) =>
      params.builder === CHAIN
        ? { ok: !caller }
        : buildsOf(workspace).begin(job.id, params, caller),
    task: ({ workspace, job, caller }, params: BuildParams) =>
      params.builder === CHAIN
        ? chainOf(workspace).task(job.id, params.project)
        : buildsOf(workspace).task(job.id, params, caller),
    finish: ({ workspace, job, caller }, params: BuildParams) =>
      params.builder === CHAIN
        ? chainOf(workspace).finish(job.id, params.project)
        : buildsOf(workspace).finish(job.id, params, caller),
  },
  // builds follow each edit: the bell's list, not a toast over the work
  settings: { notify: "bell" },
  contributes: [
    // the jobs: a build starts as the caller's (theirs to follow and cancel), and which job runs
    // each build is the runtime's own record, explicitly
    adapter<BuildJobsApi, typeof server>(BuildJobs, (f) => ({
      start: (title, key, params) => f.server.start(title, key, params),
      active: (key) => f.asRuntime().server.active(key),
      ended: (key, id) => f.asRuntime().server.ended(key, id),
    })),
    // what the chain makes of the projects' files: worked on as the runtime, read as the caller
    adapter<ChainStore, typeof server>(ChainStorage, (f) => ({
      files: instanceStorage(f.asRuntime()),
      put: (texts) => f.asRuntime().server.put(texts),
    })),
    adapter<ProductsApi>(Products, (f) => productsOf(f.workspace, f.caller)),
    provide(Pages, {
      level: "workspace",
      create: (workspace) => ({ of: (uri) => buildsOf(workspace).pageOf(uri) }),
    }),
    ...commands(),
    ...views(),
    setting({
      key: "notify",
      group: NOTICES_GROUP,
      title: "A build fails, or works again",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
  ],
  // the builds hear how their jobs end (a cancel, an error)
  start: ({ workspace }) => {
    const builds = buildsOf(workspace);
    // the projects built before are followed from the start, whether or not anyone looks at them
    builds.follow();
    const release = () => {
      builds.release();
      startedChain(workspace)?.release();
    };
    if (!workspace.registry.has(Jobs.id)) return release;
    const jobs = workspace.require(Jobs);
    // its builds that have not ended, read once the runtime wakes: reading one asks its Workflow's
    // engine where it stands, which wakes an engine that did not resume it after a host restart
    // (CellB on Node: statewalker/statewalker-platform#456), and catches the index up with one that ended meanwhile
    void jobs
      .list()
      .then((all) =>
        Promise.all(
          all
            .filter((j) => j.fragment === ID && j.ended === undefined)
            .map((j) => jobs.get(j.id).catch(() => undefined)),
        ),
      )
      .catch((e) => console.error(`${ID}: its jobs were not read:`, e));
    const stop = jobs.onChange(({ job, ended }) => {
      if (!ended || job.fragment !== ID) return;
      builds.jobEnded(job);
      startedChain(workspace)?.jobEnded(job);
    });
    // a workspace replaced: its builds' waiters are answered (their jobs go on in the next one's)
    return () => {
      stop();
      release();
    };
  },
});
