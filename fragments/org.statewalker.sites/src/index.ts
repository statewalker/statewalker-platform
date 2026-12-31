// The sites fragment: a site is a folder of Markdown pages the assistant writes from the files a
// person chose, topic by topic, each statement linked to its source and verified (run.ts). Its
// sources are read through the build fragment's chain (`Products`): what a file holds as text,
// whatever its type. Writing is a job (workflow.ts), followed and stopped as any other. Its pages
// open in the Markdown viewer; the explorer shows where each stands and starts the rest.

import {
  adapter,
  defineFragment,
  provide,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Products } from "@statewalker/fragment.build/api";
import { Model } from "@statewalker/system.agents/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  HelpSource,
  NOTICE_CHOICES,
  NOTICES_GROUP,
  Workbench,
} from "@statewalker/system.workbench/api";
import {
  ID,
  SiteJobs,
  type SiteJobsApi,
  SOURCES,
  TOPICS,
  WEBSITE,
  type WriteParams,
} from "./api.js";
import { commands } from "./commands.js";
import { INSTRUCTIONS, SKILL, TOOLS } from "./guide.js";
import { sitesHelp } from "./help.js";
import { fileActions, fileStatus } from "./info.js";
import type { server } from "./server.js";
import { LIMIT, NOTIFY, QUIET, sitesOf } from "./sites.js";
import { contentsType, sitesType, websiteType } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Sites",
  requires: [L10n, Model, Products, ProjectFiles, Views, Workbench],
  steps: {
    begin: ({ workspace, job }, params: WriteParams) => sitesOf(workspace).begin(job.id, params),
    work: ({ workspace, runtime, job, caller }, params: WriteParams) =>
      sitesOf(workspace).work(job.id, params, caller, job.starter, runtime),
    finish: ({ workspace, job }, params: WriteParams & { error?: string }) =>
      sitesOf(workspace).finish(job.id, params),
  },
  client: { source: "../client/client.tsx", components: [TOPICS, SOURCES, WEBSITE] },
  settings: { [NOTIFY]: "toast", [QUIET.key]: QUIET.default, [LIMIT.key]: LIMIT.default },
  contributes: [
    // a site is written as its caller's job; which job writes it, and the sites followed, are the
    // runtime's own record
    adapter<SiteJobsApi, typeof server>(SiteJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
      active: (site) => f.asRuntime().server.active(site),
      ended: (site, job) => f.asRuntime().server.ended(site, job),
      known: () => f.asRuntime().server.known(),
      forget: (site) => f.asRuntime().server.forget(site),
    })),
    ...commands(),
    // where agents work: how they keep a wiki
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({ name: "sites", instructions: INSTRUCTIONS, tools: TOOLS, skills: [SKILL] }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => sitesHelp }) }),
    fileStatus(),
    fileActions(),
    sitesType,
    contentsType,
    websiteType,
    setting({
      key: NOTIFY,
      group: NOTICES_GROUP,
      title: "A site is brought up to date, or out of date",
      type: "choice",
      choices: NOTICE_CHOICES,
    }),
    settingsGroup({ id: ID, title: "Sites", icon: "book-open", order: 56 }),
    setting({
      key: QUIET.key,
      group: ID,
      title: "After its files change, a site is brought up to date once they rest for",
      type: "choice",
      choices: [
        { value: "1", label: "1 minute" },
        { value: "5", label: "5 minutes" },
        { value: "30", label: "30 minutes" },
      ],
    }),
    setting({
      key: LIMIT.key,
      group: ID,
      title: "Pages written at most when files change",
      type: "choice",
      choices: [
        { value: "5", label: "5" },
        { value: "20", label: "20" },
        { value: "100", label: "100" },
      ],
    }),
  ],
  start: ({ workspace }) => sitesOf(workspace).follow(),
});
