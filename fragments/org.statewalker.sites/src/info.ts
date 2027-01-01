// What the explorer shows of a site, and offers on it: where each page stands, what its contents
// page says wrongly, and in the context menus Write, Rewrite and Stop. On another folder: a site
// written from it. For each caller, as their commands would answer.

import { Jobs, provide } from "@statewalker/core.sdk";
import {
  type AskedBy,
  type FileAction,
  FileActions,
  FileStatus,
  type FileStatusEntry,
  ProjectFiles,
} from "@statewalker/system.files/api";
import { CancelJob } from "@statewalker/system.jobs/api";
import {
  AddFacts,
  BuildSite,
  CheckSite,
  DecideProposals,
  MeasureSite,
  NewSite,
  type PageState,
  ReadSite,
  RewritePage,
  ShowContents,
  WriteSite,
} from "./api.js";
import { mayWrite, pageOf, problemsOf, siteFor } from "./commands.js";
import { COVERAGE, HEALTH, LOG, REPORT } from "./contents.js";
import type { SitePlace } from "./corpus.js";
import { buildsNotebooks } from "./notebooks.js";
import { sayIn, sitesOf } from "./sites.js";

const SEVERITY: Record<PageState, FileStatusEntry["severity"]> = {
  planned: "changed",
  writing: "changed",
  current: "ok",
  outdated: "changed",
  nothing: "warning",
  edited: "ok",
  failed: "error",
  left: "warning",
};

const isPage = (uri: string) => /\.md$/i.test(uri);

export const fileStatus = () =>
  provide(FileStatus, {
    level: "workspace",
    create: (workspace) => ({
      async read(uris, { caller }) {
        const scope = { workspace, ...(caller && { caller }) };
        const out: Record<string, FileStatusEntry[]> = {};
        // a list's files are in few folders: each looked at once
        const byFolder = Map.groupBy(uris.filter(isPage), (uri) =>
          uri.slice(0, uri.lastIndexOf("/")),
        );
        const say = byFolder.size ? await sayIn(workspace) : undefined;
        await Promise.all(
          [...byFolder].map(async ([, own]) => {
            const site = await siteFor(scope, own[0] as string);
            if (!site || !say) return;
            const { contents, pages } = await sitesOf(workspace).status(site);
            const run = { title: say("action.write"), command: WriteSite.id };
            for (const uri of own) {
              const file = pageOf(scope, site, uri);
              if (!file) {
                const problems = problemsOf(say, contents.problems);
                const count = pages.filter((p) => ["planned", "outdated"].includes(p.state)).length;
                out[uri] = [
                  ...(problems.length
                    ? [
                        {
                          severity: "warning" as const,
                          word: say("site.problems"),
                          text: problems.join(" "),
                        },
                      ]
                    : []),
                  ...(count
                    ? [
                        {
                          severity: "changed" as const,
                          word: say("site.waiting", { count }),
                          text: say("site.waiting.text", { count }),
                          ...(mayWrite(scope, site.uri) && { run: { ...run, args: { uri } } }),
                        },
                      ]
                    : []),
                ];
                continue;
              }
              const page = pages.find((p) => p.page.file === file);
              if (!page) continue;
              const { state, files, error } = page;
              out[uri] = [
                {
                  severity: SEVERITY[state],
                  word: say(`state.${state}`),
                  text: say(`state.${state}.text`, { files, error }),
                },
              ];
            }
          }),
        );
        return out;
      },
    }),
  });

export const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }: AskedBy) {
        const [uri] = uris;
        if (!uri || uris.length > 1) return [];
        const scope = { workspace, ...(caller && { caller }) };
        const say = await sayIn(workspace);
        const { mount, path } = workspace.resource(uri);
        const site = path ? await siteFor(scope, uri) : undefined;
        if (!site) {
          const kind = path
            ? (await mount.get(ProjectFiles)?.files.stats(`/${path}`))?.kind
            : "directory";
          return kind === "directory" && mayWrite(scope, mount.root)
            ? [
                {
                  title: say("action.new"),
                  icon: "file-pen",
                  group: "new",
                  command: NewSite.id,
                  args: { from: uri },
                },
              ]
            : [];
        }
        // whoever may read it is offered the website, on its contents page and its folder
        const read = pageOf(scope, site, uri)
          ? []
          : [
              {
                title: say("action.read"),
                icon: "globe",
                group: "open" as const,
                command: ReadSite.id,
                args: { uri },
              },
            ];
        if (!mayWrite(scope, site.uri)) return read;
        return [...read, ...(await offered(site))];

        async function offered(site: SitePlace): Promise<FileAction[]> {
          const sites = sitesOf(workspace);
          const job = await sites.active(site.uri);
          if (job) {
            // only whom the index lets cancel it
            const jobs = workspace.require(Jobs);
            const theirs = (await jobs.list(caller ? { caller } : {})).some((j) => j.id === job.id);
            if (theirs)
              return [
                {
                  title: say(
                    (await sites.measuring.runs(site.uri, job.id))
                      ? "action.stop.measure"
                      : (await sites.health.runs(site.uri, job.id))
                        ? "action.stop.check"
                        : "action.stop",
                  ),
                  icon: "square",
                  group: "project" as const,
                  command: CancelJob.id,
                  args: { job: job.id },
                },
              ];
          }
          const file = pageOf(scope, site, uri as string);
          if (file === REPORT || file === LOG) return [];
          const whole = {
            title: say("action.write"),
            icon: "file-pen",
            group: "project" as const,
            command: WriteSite.id,
          };
          const measure = {
            title: say("action.measure"),
            icon: "list-checks",
            group: "project" as const,
            command: MeasureSite.id,
            args: { uri },
          };
          const check = {
            title: say(file === HEALTH ? "action.check.again" : "action.check"),
            icon: "heart-pulse",
            group: "project" as const,
            command: CheckSite.id,
            args: { uri },
          };
          if (file === HEALTH)
            return [
              {
                title: say("action.decide"),
                icon: "list-checks",
                group: "project" as const,
                command: DecideProposals.id,
                args: { uri },
              },
              check,
            ];
          if (file === COVERAGE)
            return [
              {
                title: say("action.facts"),
                icon: "file-plus",
                group: "project" as const,
                command: AddFacts.id,
                args: { uri },
              },
              measure,
            ];
          if (!file) {
            const written = Object.values((await sites.state(site.uri)).pages).some((p) => p.saved);
            return [
              { ...whole, args: { uri } },
              {
                title: say("action.contents"),
                icon: "list",
                group: "project" as const,
                command: ShowContents.id,
                args: { uri },
              },
              ...(written && buildsNotebooks(workspace)
                ? [
                    {
                      title: say("action.build"),
                      icon: "notebook-text",
                      group: "project" as const,
                      command: BuildSite.id,
                      args: { uri, show: true },
                    },
                  ]
                : []),
              ...(written ? [measure, check] : []),
            ];
          }
          const { pages } = await sites.contents(site);
          if (!pages.some((p) => p.file === file)) return [];
          return [
            { ...whole, title: say("action.page"), args: { uri, page: true } },
            {
              title: say("action.rewrite"),
              icon: "pencil",
              group: "project" as const,
              command: RewritePage.id,
              args: { uri },
            },
          ];
        }
      },
    }),
  });
