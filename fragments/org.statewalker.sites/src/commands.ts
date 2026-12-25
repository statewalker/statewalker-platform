// The sites' commands. Each acts as its caller: a site they do not see is answered as none, and
// writing one, or making one, needs write access to its folder.

import {
  Access,
  type CommandScope,
  type Ctx,
  command,
  fail,
  Projects,
  Views,
} from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { FileContent, OpenResource, ProjectFiles } from "@statewalker/system.files/api";
import { type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import {
  AddFacts,
  ListSites,
  MeasureSite,
  NewSite,
  RewritePage,
  ShowSites,
  SITES_TYPE,
  SiteJobs,
  SiteStatus,
  sitesView,
  WriteSite,
} from "./api.js";
import { CONTENTS, parseContents, writeContents } from "./contents.js";
import { addressOf, type Corpus, corpusOf, projectOf, type SitePlace, siteAt } from "./corpus.js";
import { overview } from "./overview.js";
import { propose } from "./prompts.js";
import { sayIn, sitesOf } from "./sites.js";
import type { Say } from "./texts.js";

/** Who the caller is; "" for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** What the caller may do at `uri` (named as its files are). */
const rights = ({ workspace, caller }: Pick<CommandScope, "workspace" | "caller">, uri: string) =>
  caller ? workspace.require(Access).of({ caller })(addressOf(uri)) : "admin";
export const mayWrite = (scope: Pick<CommandScope, "workspace" | "caller">, uri: string) =>
  ["write", "admin"].includes(rights(scope, uri));

/** The site at `uri` the caller sees. */
export async function siteFor(
  scope: Pick<CommandScope, "workspace" | "caller">,
  uri: string,
): Promise<SitePlace | undefined> {
  const site = await siteAt(scope.workspace, uri).catch(() => undefined);
  return site && rights(scope, `${site.uri}/${CONTENTS}`) !== "hidden" ? site : undefined;
}

/** The file of a site's page `uri` names, if it names one of its folder's. */
export function pageOf(
  { workspace }: Pick<CommandScope, "workspace">,
  site: SitePlace,
  uri: string,
) {
  const { mount, path } = workspace.resource(uri);
  const at = `${mount.root.replace(/\/+$/, "")}/${path}`;
  const file = at.startsWith(`${site.uri}/`) ? at.slice(site.uri.length + 1) : "";
  return file && !file.includes("/") && file !== CONTENTS ? file : undefined;
}

const ask = (ctx: Ctx, dialog: DialogSpec) => {
  const user = whose(ctx);
  return ctx.get(Workbench).ask({ ...dialog, ...(user && { answeredBy: user }) });
};
const buttons = (say: Say, label: string) => [
  { id: "ok", label, variant: "primary" as const },
  { id: "cancel", label: say("cancel") },
];

/** Starts writing a site as the caller, after the checks all its commands make. */
async function write(
  ctx: Ctx,
  token: typeof WriteSite | typeof RewritePage,
  { uri, page, remark }: { uri: string; page?: boolean; remark?: string },
): Promise<string> {
  const { workspace } = ctx;
  const site = await siteFor(ctx, uri);
  const file = site && pageOf(ctx, site, uri);
  if (!site) return fail(token, "no-site", { uri });
  if (!mayWrite(ctx, site.uri)) return fail(token, "read-only", { uri });
  const sites = sitesOf(workspace);
  const contents = await sites.contents(site);
  const only = page ? contents.pages.find((p) => p.file === file) : undefined;
  if (page && !only) return fail(token, "no-site", { uri });
  if (!(await sites.model())) return fail(token, "no-model", {});
  const say = await sayIn(workspace);
  const started = await sites.start(
    only
      ? say("job.page", { page: only.title })
      : say("job.write", { site: contents.title || site.name }),
    {
      site: site.uri,
      mode: "write",
      ...(only && { only: only.file }),
      ...(only && remark?.trim() && { remark: remark.trim() }),
    },
    ctx.get(SiteJobs),
  );
  return "job" in started ? started.job : fail(token, "busy", { job: started.busy });
}

/** The site the caller may change, with a model that answers. */
async function ready(ctx: Ctx, token: typeof MeasureSite | typeof AddFacts, uri: string) {
  const site = await siteFor(ctx, uri);
  if (!site) return fail(token, "no-site", { uri });
  if (!mayWrite(ctx, site.uri)) return fail(token, "read-only", { uri });
  const sites = sitesOf(ctx.workspace);
  if (!(await sites.model())) return fail(token, "no-model", {});
  return { site, sites, say: await sayIn(ctx.workspace) };
}

// ---- a new site ------------------------------------------------------------------------------

/** The headings of each file, for the model that proposes the contents: fewer of each when they
 * are many. */
const HEADINGS = 1200;
async function outline(ctx: Ctx, project: string, corpus: Corpus) {
  const products = ctx.workspace.requireFor(Products, undefined);
  const each = Math.max(1, Math.floor(HEADINGS / Math.max(1, corpus.files.length)));
  return Promise.all(
    corpus.files.slice(0, HEADINGS / 2).map(async (path) => {
      const sections = (await products.sections(project, path)) ?? [];
      return {
        path,
        headings: sections
          .filter((s) => s.title)
          .slice(0, each)
          .map((s) => s.title.slice(0, 120)),
      };
    }),
  );
}

/** The project a new site goes in, when nobody named a folder: the only one the caller may write
 * to, or, when a person may be asked, the one they pick; by its name when they are many. "" when
 * they gave up. */
const PICKED = 8;
async function pickProject(ctx: Ctx, say: Say, asks: boolean): Promise<string | undefined> {
  const { workspace, caller } = ctx;
  const projects = workspace.registry.has(Projects.id)
    ? await workspace.require(Projects).list(caller ? { caller } : {})
    : [];
  const places = projects.length
    ? projects.map(({ uri, name }) => ({ uri, name }))
    : workspace.mounts().map(({ root }) => ({ uri: root, name: root.replace(/^.*:\/\//, "") }));
  const own = places.filter(({ uri }) => mayWrite(ctx, uri.replace(/\/+$/, "")));
  if (own.length < 2) return own[0]?.uri;
  if (!asks) return undefined;
  if (own.length > PICKED) {
    const { choice, values } = await ask(ctx, {
      title: say("new.where"),
      message: `${say("new.where.message")}\n\n${own.map(({ name }) => name).join(", ")}`,
      inputs: [{ name: "project", label: say("new.project"), value: own[0]?.name ?? "" }],
      choices: buttons(say, say("new.next")),
    });
    if (choice !== "ok") return "";
    const named = String(values.project ?? "").trim();
    return own.find(({ name }) => name === named)?.uri;
  }
  const answer = await ask(ctx, {
    title: say("new.where"),
    message: say("new.where.message"),
    choices: [
      ...own.map(({ name }, i) => ({ id: String(i), label: name })),
      { id: "cancel", label: say("cancel") },
    ],
  });
  return own[Number(answer.choice)]?.uri ?? "";
}

async function newSite(
  ctx: Ctx,
  input: { from?: string; name?: string; sources?: string[]; write?: boolean },
) {
  const { workspace } = ctx;
  const say = await sayIn(workspace);
  // where: the project of the folder it is about
  const folderUri = input.from ?? (await pickProject(ctx, say, input.name === undefined));
  if (folderUri === "") return { cancelled: true as const };
  if (!folderUri) return fail(NewSite, "no-folder", {});
  const from = workspace.resource(folderUri);
  const at = [from.mount.root.replace(/\/+$/, ""), from.path].filter(Boolean).join("/");
  const project = await projectOf(workspace, at);
  if (!project || rights(ctx, at) === "hidden") return fail(NewSite, "no-folder", {});
  const stats = from.path
    ? await from.mount.require(ProjectFiles).files.stats(`/${from.path}`)
    : undefined;
  const folder = stats?.kind === "file" ? at.slice(0, at.lastIndexOf("/")) : at;
  const inside = folder.slice(project.length + 1);

  let { name, sources = [inside ? `${inside}/**` : "**"] } = input;
  if (name === undefined) {
    const answer = await ask(ctx, {
      title: say("new.title"),
      message: say("new.message"),
      inputs: [
        {
          name: "name",
          label: say("new.name"),
          value: say("new.default", { folder: folder.slice(folder.lastIndexOf("/") + 1) }),
        },
        { name: "sources", label: say("new.sources"), value: sources.join(", ") },
      ],
      choices: buttons(say, say("new.next")),
    });
    if (answer.choice !== "ok") return { cancelled: true as const };
    name = String(answer.values.name ?? "");
    sources = String(answer.values.sources ?? "").split(",");
  }
  sources = sources.map((x) => x.trim()).filter(Boolean);
  name = name.trim();
  if (!name || name.startsWith(".") || /[/\\:]/.test(name) || name.length > 100)
    return fail(NewSite, "not-a-name", { name });
  let folderName = name;
  for (let n = 2; await exists(ctx, `${project}/${folderName}`); n++) {
    if (input.name !== undefined)
      return fail(NewSite, "exists", { uri: addressOf(`${project}/${name}`) });
    folderName = `${name} ${n}`;
  }
  const site: SitePlace = {
    uri: `${project}/${folderName}`,
    name: folderName,
    project,
    folder: folderName,
  };
  if (!mayWrite(ctx, site.uri)) return fail(NewSite, "read-only", { uri: addressOf(site.uri) });

  const sites = sitesOf(workspace);
  const model = await sites.model();
  if (!model) return fail(NewSite, "no-model", {});
  const corpus = await corpusOf(workspace, site, sources);
  if (!corpus.files.length) return fail(NewSite, "no-files", {});
  const proposed = await propose(model, whose(ctx), name, await outline(ctx, project, corpus));
  const text = writeContents(name, sources, proposed.length ? proposed : [{ title: name }]);
  const uri = addressOf(`${site.uri}/${CONTENTS}`);
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
  await workspace.resource(uri).requireFor(FileContent, ctx.caller).write(text);
  const { pages } = parseContents(text);
  const made = {
    uri,
    pages: pages.length,
    files: corpus.files.length,
    unread: corpus.unread,
  };
  let now = input.write;
  if (now === undefined && input.name === undefined) {
    await ctx.command(OpenResource)({ uri });
    const answer = await ask(ctx, {
      title: say("ready.title"),
      message: [
        say("ready.message", { pages: made.pages, files: made.files }),
        ...(corpus.unread.length
          ? [
              say("ready.unread", {
                count: corpus.unread.length,
                names: `${corpus.unread.slice(0, 5).join(", ")}${corpus.unread.length > 5 ? "…" : ""}`,
              }),
            ]
          : []),
      ].join(" "),
      choices: [
        { id: "ok", label: say("ready.write"), variant: "primary" },
        { id: "cancel", label: say("ready.edit") },
      ],
    });
    now = answer.choice === "ok";
  }
  return now ? { ...made, job: await write(ctx, WriteSite, { uri }) } : made;
}

const exists = async ({ workspace }: Ctx, uri: string) => {
  const { mount, path } = workspace.resource(addressOf(uri));
  return mount.require(ProjectFiles).files.exists(`/${path}`);
};

export const commands = () => [
  command(NewSite, newSite),
  command(WriteSite, async (ctx, input) => ({ job: await write(ctx, WriteSite, input) })),
  command(RewritePage, async (ctx, { uri }) => {
    const say = await sayIn(ctx.workspace);
    const site = await siteFor(ctx, uri);
    const file = site && pageOf(ctx, site, uri);
    if (!site || !file) return fail(RewritePage, "no-site", { uri });
    const { pages } = await sitesOf(ctx.workspace).contents(site);
    const page = pages.find((p) => p.file === file);
    if (!page) return fail(RewritePage, "no-site", { uri });
    const answer = await ask(ctx, {
      title: say("rewrite.title", { page: page.title }),
      message: say("rewrite.message"),
      inputs: [{ name: "remark", label: say("rewrite.remark"), value: "" }],
      choices: buttons(say, say("rewrite.do")),
    });
    if (answer.choice !== "ok") return { cancelled: true as const };
    const remark = String(answer.values.remark ?? "");
    return { job: await write(ctx, RewritePage, { uri, page: true, remark }) };
  }),
  command(MeasureSite, async (ctx, { uri }) => {
    const { site, sites, say } = await ready(ctx, MeasureSite, uri);
    const now = await sites.now(site);
    const title = now.contents.title || site.name;
    const answer = await ask(ctx, {
      title: say("measure.title", { site: title }),
      message: say("measure.message", await sites.measuring.estimate(now)),
      choices: buttons(say, say("measure.do")),
    });
    if (answer.choice !== "ok") return { cancelled: true as const };
    const started = await sites.start(
      say("job.measure", { site: title }),
      { site: site.uri, mode: "measure" },
      ctx.get(SiteJobs),
    );
    return "job" in started
      ? { job: started.job }
      : fail(MeasureSite, "busy", { job: started.busy });
  }),
  command(AddFacts, async (ctx, { uri }) => {
    const { site, sites, say } = await ready(ctx, AddFacts, uri);
    const now = await sites.now(site);
    if (!(await sites.measuring.addable(now)).size) return fail(AddFacts, "nothing-left", {});
    const started = await sites.start(
      say("job.write", { site: now.contents.title || site.name }),
      { site: site.uri, mode: "write", facts: true },
      ctx.get(SiteJobs),
    );
    return "job" in started ? started : fail(AddFacts, "busy", { job: started.busy });
  }),
  command(ListSites, async (ctx) => {
    const level = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).level;
    const sites = await overview(ctx.workspace, {
      may: (uri) => rights(ctx, uri),
      stops: (starter) => level === "admin" || starter === whose(ctx),
    });
    return {
      sites: sites.map(({ uri, title, state, pages, waiting, failed }) => ({
        uri,
        title,
        state,
        pages,
        waiting,
        failed,
      })),
    };
  }),
  command(
    ShowSites,
    async (ctx) => {
      const user = whose(ctx);
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: sitesView(user), type: SITES_TYPE, params: user ? { user } : {} }),
      };
    },
    { menu: { menu: "view", group: "assistant", order: 5, icon: "library" } },
  ),
  command(SiteStatus, async (ctx, { uri }) => {
    const site = await siteFor(ctx, uri);
    if (!site) return fail(SiteStatus, "no-site", { uri });
    const { contents, pages } = await sitesOf(ctx.workspace).status(site);
    const say = await sayIn(ctx.workspace);
    return {
      uri: addressOf(site.uri),
      title: contents.title || site.name,
      sources: contents.sources,
      pages: pages.map(({ page, ...p }) => ({
        ...p,
        uri: addressOf(`${site.uri}/${page.file}`),
        title: page.title,
      })),
      problems: problemsOf(say, contents.problems),
    };
  }),
];

/** What a contents page says that cannot be followed, in words. */
export const problemsOf = (say: Say, problems: ReturnType<typeof parseContents>["problems"]) =>
  problems.map(({ line, problem, text }) => say(`problem.${problem}`, { line, text }));
