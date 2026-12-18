// The build fragment (statewalker/statewalker-root#859; the projects ADR's decision 11): the
// build system builder fragments contribute to. Builds run on webrun-builder, incrementally and
// resumably, triggered by the project change stream; each builder's state is in its own
// instance; output goes to the manifest's output folder; problems show in the Problems view,
// progress through notifications and status. Each build runs as a job (statewalker/statewalker-
// root#882), one step per task, so it survives a host restart and shows in the Jobs views.

import { defineFragment, Jobs, Views } from "@statewalker/core.kernel";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, PROBLEMS_PANEL } from "./api.js";
import { buildsOf } from "./builds.js";
import { commands, menus } from "./commands.js";
import { server } from "./server.js";
import { views } from "./views.js";
import type { BuildParams } from "./workflow.js";
import { BuildFlow } from "./workflow.js";

export default defineFragment({
  id: ID,
  version: "1.0.0",
  title: "Build",
  requires: [L10n, ProjectFiles, Views],
  // its client half: the Problems view's panel (client/client.tsx)
  client: { source: "../client/client.tsx", components: [PROBLEMS_PANEL] },
  // a build is a job (statewalker/statewalker-root#882): its Workflow, started by its server half,
  // its steps run here, in the runtime (builds.ts)
  server,
  bindings: { workflows: [{ name: "build", class: BuildFlow }] },
  // each as the job's starter (`caller`: theirs for that step), none for the runtime's own
  steps: {
    begin: ({ workspace, job, caller }, params: BuildParams) =>
      buildsOf(workspace).begin(job.id, params, caller),
    task: ({ workspace, job, caller }, params: BuildParams) =>
      buildsOf(workspace).task(job.id, params, caller),
    finish: ({ workspace, job, caller }, params: BuildParams) =>
      buildsOf(workspace).finish(job.id, params, caller),
  },
  contributes: (f) => [...commands(f), ...menus(), ...views()],
  // the builds hear how their jobs end (a cancel, an error), and start theirs through f
  start: ({ workspace }, f) => {
    const builds = buildsOf(workspace, f);
    if (!workspace.registry.has(Jobs.id)) return undefined;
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
      if (ended && job.fragment === ID) builds.jobEnded(job);
    });
    // a workspace replaced: its builds' waiters are answered (their jobs go on in the next one's)
    return () => {
      stop();
      builds.release();
    };
  },
});
