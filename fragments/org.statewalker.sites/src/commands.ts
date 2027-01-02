// The sites' commands. Each acts as its caller: a site they do not see is answered as none, and
// writing one, or making one, needs write access to its folder.

import {
  Access,
  type CommandScope,
  type Ctx,
  command,
  fail,
  isFail,
  Projects,
  plainUri,
  shownPath,
  Views,
} from "@statewalker/core.sdk";
import { AuthError, agentOf, notHeldToPart } from "@statewalker/core.sdk/access";
import { Build, Products } from "@statewalker/fragment.build/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { noModel } from "@statewalker/system.agents/no-model";
import { FileContent, OpenResource, ProjectFiles } from "@statewalker/system.files/api";
import { type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  AddFacts,
  AddPage,
  BuildSite,
  CheckSite,
  CONTENTS_TYPE,
  contentsView,
  DecideProposals,
  EditContents,
  type EditInput,
  ListSites,
  MeasureSite,
  NewSite,
  ReadSite,
  RewritePage,
  ShowContents,
  ShowSites,
  SITES_TYPE,
  SiteJobs,
  SiteStatus,
  sitesView,
  WEBSITE_TYPE,
  WriteSite,
  websiteView,
} from "./api.js";
import { CONTENTS, parseContents, writeContents } from "./contents.js";
import {
  addressOf,
  type Corpus,
  codeOf,
  corpusOf,
  projectOf,
  type SitePlace,
  siteAt,
  textAt,
} from "./corpus.js";
import { type Edit, edit, itemsOf, rowsOf } from "./edit.js";
import { wordsOf } from "./health-report.js";
import { type Doer, pagesNamed } from "./log.js";
import { asNotebooks, buildsNotebooks, isNotebooks } from "./notebooks.js";
import { overview } from "./overview.js";
import { numbersNamed, renderGiven } from "./page.js";
import { propose } from "./prompts.js";
import { checkQuotes, type Quoted } from "./quotes.js";
import { steeringOf } from "./repository.js";
import { pageTexts, sayIn, sitesOf } from "./sites.js";
import type { Say } from "./texts.js";

/** Who the caller is; "" for the runtime's own work. */
export const whose = (scope: CommandScope) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** Who the caller is in a site's log. */
const doerOf = ({ runtime, caller }: Pick<CommandScope, "runtime" | "caller">): Doer => {
  const { user, agent } = caller ? runtime.principal({ caller }) : { user: "", agent: undefined };
  return { user, ...(agent && { agent: agentOf(agent).name }) };
};

/** What the caller may do at `uri` (named as its files are). */
const rights = ({ workspace, caller }: Pick<CommandScope, "workspace" | "caller">, uri: string) =>
  caller ? workspace.require(Access).of({ caller })(addressOf(uri)) : "admin";
export const mayWrite = (scope: Pick<CommandScope, "workspace" | "caller">, uri: string) =>
  ["write", "admin"].includes(rights(scope, uri));

/** Throws for an agent held to a part of `project` (named as its files are): what writes a site reads
 * the project's files as the runtime, and the site's sources may change while it does. */
function assertWhole(ctx: Ctx, project: string) {
  if (!notHeldToPart(ctx, [{ uri: addressOf(project) }]).length)
    throw new AuthError(
      403,
      `Some files of ${addressOf(project)} are closed to you, and what writes a site reads them all. Open them first, if you may, or ask a person to do this`,
    );
}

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
  assertWhole(ctx, site.project);
  const sites = sitesOf(workspace);
  const contents = await sites.contents(site);
  const only = page ? contents.pages.find((p) => p.file === file) : undefined;
  if (page && !only) return fail(token, "no-site", { uri });
  if (!(await sites.model())) return fail(token, "no-model", await noModel(ctx));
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
async function ready(
  ctx: Ctx,
  token: typeof MeasureSite | typeof AddFacts | typeof CheckSite,
  uri: string,
) {
  const site = await siteFor(ctx, uri);
  if (!site) return fail(token, "no-site", { uri });
  if (!mayWrite(ctx, site.uri)) return fail(token, "read-only", { uri });
  assertWhole(ctx, site.project);
  const sites = sitesOf(ctx.workspace);
  if (!(await sites.model())) return fail(token, "no-model", await noModel(ctx));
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

/** The project or storage a new site goes in, when nobody named a folder: the only one the caller may write
 * to, or, when a person may be asked, the one they pick; by its name when they are many. "" when
 * they gave up. */
const PICKED = 8;
async function pickProject(ctx: Ctx, say: Say, asks: boolean): Promise<string | undefined> {
  const { workspace, caller } = ctx;
  const projects = workspace.registry.has(Projects.id)
    ? await workspace.require(Projects).list(caller ? { caller } : {})
    : [];
  // the projects, and the storages: documents often lie in one, in no project
  const trimmed = (uri: string) => plainUri(uri).replace(/\/+$/, "");
  const known = projects.map(({ uri, name }) => ({ uri: trimmed(uri), name }));
  const roots = workspace.storages().map(({ root }) => trimmed(root));
  // a call that nobody watches keeps to the projects, while there are any
  const places = [
    ...known,
    ...(asks || !known.length ? roots : [])
      .filter((root) => !known.some(({ uri }) => uri === root))
      .map((uri) => ({ uri, name: shownPath(uri) })),
  ];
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

/** The files `sources` name, as paths of `project`: a folder stands for all it holds, and an address
 * within the project ("/notes/documents") for its path there. */
async function pathsIn(ctx: Ctx, project: string, sources: string[]): Promise<string[]> {
  const { files } = ctx.workspace.resource(addressOf(project)).mount.require(ProjectFiles);
  const starts = [`${project}/`, `${shownPath(project)}/`];
  const inMount = ctx.workspace.resource(addressOf(project)).path;
  return Promise.all(
    sources.map(async (source) => {
      const not = source.startsWith("!") ? "!" : "";
      const given = source.slice(not.length).trim();
      const start = starts.find((s) => given.startsWith(s));
      const path = (start ? given.slice(start.length) : given.replace(/^\/+/, "")).replace(
        /\/+$/,
        "",
      );
      if (!path || path.includes("*")) return `${not}${path || "**"}`;
      const stats = await files.stats(`/${inMount ? `${inMount}/` : ""}${path}`).catch(() => {});
      return `${not}${path}${stats?.kind === "directory" ? "/**" : ""}`;
    }),
  );
}

const STEERING = ".devin/wiki.json";

/** The files as a repository of code, with what its own file asks of a wiki, when they are one. */
async function codeIn(ctx: Ctx, site: SitePlace, corpus: Corpus) {
  const repository = await codeOf(ctx.workspace, site, corpus);
  if (!repository) return undefined;
  // it may be hidden from the search, and no source: whoever makes the site must see it, and all
  // who will read what it says
  const path = [repository.root, STEERING].filter(Boolean).join("/");
  const uri = `${site.project}/${path}`;
  const access = ctx.workspace.registry.has(Access.id) ? ctx.workspace.require(Access) : undefined;
  const open =
    rights(ctx, uri) !== "hidden" &&
    (!access?.covers || access.covers(addressOf(uri), addressOf(site.uri)));
  const steering = open
    ? steeringOf((await textAt(ctx.workspace, uri).catch(() => "")) ?? "")
    : undefined;
  return { repository, ...(steering && { steering }) };
}

async function newSite(
  ctx: Ctx,
  input: { from?: string; name?: string; sources?: string[]; write?: boolean },
) {
  const { workspace } = ctx;
  const say = await sayIn(workspace);
  const sites = sitesOf(workspace);
  // before anything is asked or typed for nothing
  const model = await sites.model();
  if (!model) return fail(NewSite, "no-model", await noModel(ctx));
  // where: the project of the folder it is about
  const folderUri = input.from ?? (await pickProject(ctx, say, input.name === undefined));
  if (folderUri === "") return { cancelled: true as const };
  if (!folderUri) return fail(NewSite, "no-folder", {});
  const from = workspace.resource(folderUri);
  const at = [from.mount.root.replace(/\/+$/, ""), from.path].filter(Boolean).join("/");
  const project = await projectOf(workspace, at);
  if (!project || rights(ctx, at) === "hidden") return fail(NewSite, "no-folder", {});
  assertWhole(ctx, project);
  const stats = from.path
    ? await from.mount.require(ProjectFiles).files.stats(`/${from.path}`)
    : undefined;
  const folder = stats?.kind === "file" ? at.slice(0, at.lastIndexOf("/")) : at;
  const inside = folder.slice(project.length + 1);

  /** The site that these make, and its files; refused for what is wrong with them. */
  const checked = async (named: string, given: string[]) => {
    const name = named.trim();
    if (!name || name.startsWith(".") || /[/\\:]/.test(name) || name.length > 100)
      return fail(NewSite, "not-a-name", { name });
    let folderName = name;
    for (let n = 2; await exists(ctx, `${project}/${folderName}`); n++) {
      if (input.name !== undefined)
        return fail(NewSite, "exists", { uri: addressOf(`${project}/${name}`) });
      folderName = `${name} ${n}`;
    }
    const uri = `${project}/${folderName}`;
    const site: SitePlace = { uri, name: folderName, project, folder: folderName };
    if (!mayWrite(ctx, uri)) return fail(NewSite, "read-only", { uri: addressOf(uri) });
    const sources = await pathsIn(ctx, project, given.map((x) => x.trim()).filter(Boolean));
    const corpus = await corpusOf(workspace, site, sources);
    if (!corpus.files.length) return fail(NewSite, "no-files", {});
    return { name, sources, site, corpus };
  };
  const typed = async () => {
    let name = say("new.default", { folder: folder.slice(folder.lastIndexOf("/") + 1) });
    let sources = (input.sources ?? [inside ? `${inside}/**` : "**"]).join(", ");
    // asked again, with what was typed, until it can be done
    for (let wrong = ""; ; ) {
      const answer = await ask(ctx, {
        title: say("new.title"),
        message: [wrong, say("new.message", { place: shownPath(project) })]
          .filter(Boolean)
          .join("\n\n"),
        inputs: [
          { name: "name", label: say("new.name"), value: name },
          { name: "sources", label: say("new.sources"), value: sources },
        ],
        choices: buttons(say, say("new.next")),
      });
      if (answer.choice !== "ok") return undefined;
      name = String(answer.values.name ?? "");
      sources = String(answer.values.sources ?? "");
      try {
        return await checked(name, sources.split(","));
      } catch (e) {
        if (isFail(e, NewSite, "not-a-name")) wrong = say("new.wrong.name");
        else if (isFail(e, NewSite, "no-files"))
          wrong = say("new.wrong.files", { place: shownPath(project) });
        else throw e;
      }
    }
  };
  const chosen =
    input.name === undefined
      ? await typed()
      : await checked(input.name, input.sources ?? [inside ? `${inside}/**` : "**"]);
  if (!chosen) return { cancelled: true as const };
  const { name, sources, site, corpus } = chosen;
  const code = await codeIn(ctx, site, corpus);
  const files = code ? [] : await outline(ctx, project, corpus);
  const proposed = await propose(model, whose(ctx), name, files, code).catch((e) =>
    fail(NewSite, "unanswered", { reason: e instanceof Error ? e.message : String(e) }),
  );
  const text = writeContents(name, sources, proposed.length ? proposed : [{ title: name }]);
  const uri = addressOf(`${site.uri}/${CONTENTS}`);
  if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
  await workspace.resource(uri).requireFor(FileContent, ctx.caller).write(text);
  const { pages } = parseContents(text);
  await sites.note(site, doerOf(ctx), (say) => [say("log.made", { pages: pages.length })]);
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
    if (!(await sitesOf(ctx.workspace).model()))
      return fail(RewritePage, "no-model", await noModel(ctx));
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
  command(CheckSite, async (ctx, { uri }) => {
    const { site, sites, say } = await ready(ctx, CheckSite, uri);
    const { title } = await sites.contents(site);
    const started = await sites.start(
      say("job.check", { site: title || site.name }),
      { site: site.uri, mode: "health" },
      ctx.get(SiteJobs),
    );
    return "job" in started ? started : fail(CheckSite, "busy", { job: started.busy });
  }),
  command(DecideProposals, decide),
  command(BuildSite, async (ctx, { uri, show }) => {
    const { workspace } = ctx;
    const site = await siteFor(ctx, uri);
    if (!site) return fail(BuildSite, "no-site", { uri });
    const manifest = addressOf(`${site.uri}/.project/manifest.json`);
    if (!mayWrite(ctx, site.uri) || !mayWrite(ctx, plainUri(manifest)))
      return fail(BuildSite, "read-only", { uri });
    if (!buildsNotebooks(workspace)) return fail(BuildSite, "no-builder", {});
    // projects do not nest: a manifest of its own would be read by nobody
    const around = (await workspace.require(Projects).of(addressOf(site.uri)))?.uri;
    if (around && plainUri(around).replace(/\/+$/, "") !== site.uri)
      return fail(BuildSite, "in-project", { uri, project: around });
    const sites = sitesOf(workspace);
    if (!(await sites.withoutCode(site, ctx.caller)))
      return fail(BuildSite, "busy", { job: (await sites.active(site.uri))?.id ?? "" });
    const [contents, { pages }] = await Promise.all([sites.contents(site), sites.state(site.uri)]);
    if (await asNotebooks(workspace, site, contents, Object.keys(pages), ctx.caller))
      return fail(BuildSite, "bad-manifest", { uri: manifest });
    const project = (await ctx.get(Projects).of(addressOf(site.uri)))?.uri ?? addressOf(site.uri);
    const { builds } = await ctx.command(Build)({ project });
    if (show && workspace.registry.command(ShowPreview.id))
      await ctx.command(ShowPreview)({ project });
    return { project, ok: builds.every((b) => b.state === "ok") };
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
    { menu: { menu: "view", order: 5, icon: "globe" } },
  ),
  command(SiteStatus, async (ctx, { uri }) => {
    const site = await siteFor(ctx, uri);
    if (!site) return fail(SiteStatus, "no-site", { uri });
    const { contents, pages } = await sitesOf(ctx.workspace).status(site);
    const sites = sitesOf(ctx.workspace);
    const say = await sayIn(ctx.workspace);
    const proposals = (await sites.health.any(site)) ? (await sites.proposals(site)).proposals : [];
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
      topics: rowsOf((await textAt(ctx.workspace, `${site.uri}/${CONTENTS}`)) ?? "").map(
        ({ id, depth, title, description, file }) => ({
          at: id,
          depth,
          title,
          description,
          ...(file && { page: addressOf(`${site.uri}/${file}`) }),
        }),
      ),
      proposals: proposals.map((p) => ({
        id: p.id,
        kind: p.kind,
        text: wordsOf(p, contents, say),
      })),
    };
  }),
  command(EditContents, editContents),
  command(AddPage, addPage),
  command(ShowContents, async (ctx, { uri }) => {
    const site = await siteFor(ctx, uri);
    return site
      ? shown(ctx, site, CONTENTS_TYPE, contentsView)
      : fail(ShowContents, "no-site", { uri });
  }),
  command(ReadSite, async (ctx, { uri }) => {
    const site = await siteFor(ctx, uri);
    return site ? shown(ctx, site, WEBSITE_TYPE, websiteView) : fail(ReadSite, "no-site", { uri });
  }),
];

/** Opens a view of a site for the caller, in front on their page: also when it is open already,
 * behind another tab or a phone's drawer. */
async function shown(
  ctx: Ctx,
  site: SitePlace,
  type: string,
  idOf: (user: string, site: string) => string,
) {
  const user = whose(ctx);
  const surfaceId = await ctx.get(Views).open({
    id: idOf(user, site.uri),
    type,
    params: { site: site.uri, ...(user && { user }) },
  });
  ctx
    .get(Workbench)
    .focus(surfaceId, user ? { user, ...(ctx.page ? { page: ctx.page } : {}) } : undefined);
  return { surfaceId };
}

// ---- the contents ----------------------------------------------------------------------------

/** What waits for the one before it on the same contents page: each reads what the last wrote. */
const turns = new WeakMap<object, Map<string, Promise<unknown>>>();
function inTurn<T>(ws: object, site: string, run: () => Promise<T>): Promise<T> {
  const own = turns.get(ws) ?? new Map<string, Promise<unknown>>();
  turns.set(ws, own);
  const next = (own.get(site) ?? Promise.resolve()).then(run, run);
  const over: Promise<unknown> = next
    .catch(() => {})
    .then((): unknown => own.get(site) === over && own.delete(site));
  own.set(site, over);
  return next;
}

async function editContents(ctx: Ctx, input: EditInput) {
  const { workspace } = ctx;
  const site = await siteFor(ctx, input.uri);
  if (!site) return fail(EditContents, "no-site", { uri: input.uri });
  const uri = addressOf(`${site.uri}/${CONTENTS}`);
  if (!mayWrite(ctx, `${site.uri}/${CONTENTS}`)) return fail(EditContents, "read-only", { uri });
  const say = await sayIn(workspace);
  const read = async () => (await textAt(workspace, `${site.uri}/${CONTENTS}`)) ?? "";
  const before = await read();
  const items = itemsOf(before);
  const item = items.find((x) => x.id === input.at);
  const cancelled = { cancelled: true as const };
  /** One line asked for, when the call does not give it. */
  const line = async (given: string | undefined, title: string, label: string, value: string) => {
    if (given !== undefined) return given;
    const { choice, values } = await ask(ctx, {
      title,
      inputs: [{ name: "text", label, value }],
      choices: buttons(say, say("contents.ok")),
    });
    return choice === "ok" ? String(values.text ?? "") : undefined;
  };
  if (
    !item &&
    (input.at !== undefined || ["title", "describe", "remove", "move"].includes(input.do))
  )
    return fail(EditContents, "changed", {});
  const at = input.at ?? "";
  let e: Edit;
  if (input.do === "title") {
    const title = await line(
      input.title,
      say("contents.rename"),
      say("contents.title"),
      item?.title ?? "",
    );
    if (title === undefined) return cancelled;
    e = { do: "title", at, title };
  } else if (input.do === "describe") {
    const description = await line(
      input.description,
      say("contents.describe.of", { title: item?.title }),
      say("contents.description"),
      item?.description ?? "",
    );
    if (description === undefined) return cancelled;
    e = { do: "describe", at, description };
  } else if (input.do === "add") {
    const page = input.page ?? true;
    const title = await line(
      input.title,
      say(page ? "contents.add.page" : "contents.add.section"),
      say("contents.title"),
      "",
    );
    if (title === undefined) return cancelled;
    e = { do: "add", title, page, ...(item && { at }), ...(input.under && { under: true }) };
  } else if (input.do === "remove") {
    const under = items.filter((x) => item && x.line > item.line && x.line < item.end).length;
    if ((input.confirm ?? true) && item && (item.href !== undefined || under)) {
      const sure = await confirmed(ctx, {
        title: say("contents.remove.sure", { title: item.title }),
        message: [
          ...(under ? [say("contents.remove.under", { count: under })] : []),
          say("contents.remove.text"),
        ].join(" "),
        yes: say("contents.remove"),
      });
      if (!sure) return cancelled;
    }
    e = { do: "remove", at };
  } else if (input.do === "move") e = { do: "move", at, to: input.to ?? "down" };
  else if (input.do === "sources") {
    let sources = input.sources;
    if (!sources) {
      // a path with a comma stands in quotes
      const now = parseContents(before)
        .sources.map((x) => (x.includes(",") ? `"${x}"` : x))
        .join(", ");
      const text = await line(undefined, say("contents.sources.change"), say("new.sources"), now);
      if (text === undefined || text === now) return cancelled;
      sources = [...text.matchAll(/"([^"]*)"|[^,]+/g)].map((m) => (m[1] ?? m[0]).trim());
    }
    e = { do: "sources", sources };
  } else {
    const other = parseContents(before).onChange === "mark" ? "rewrite" : "mark";
    e = { do: "when", change: input.change ?? other };
  }
  return inTurn(workspace, site.uri, async () => {
    const { mount, path } = workspace.resource(addressOf(site.uri));
    const names: string[] = [];
    if (e.do === "add")
      for await (const { name } of mount.require(ProjectFiles).files.list(`/${path}`))
        names.push(name);
    const made = edit(await read(), e, names);
    if ("refused" in made) return fail(EditContents, made.refused, {});
    if (ctx.caller) ctx.get(Access).assert(uri, "write", { caller: ctx.caller });
    await workspace.resource(uri).requireFor(FileContent, ctx.caller).write(made.text);
    return made.at ? { at: made.at } : {};
  });
}

// ---- what is proposed ------------------------------------------------------------------------

async function decide(
  ctx: Ctx,
  input: { uri: string; accept?: string[] | undefined; refuse?: string[] | undefined },
) {
  const { workspace, caller } = ctx;
  const { uri } = input;
  const site = await siteFor(ctx, uri);
  if (!site) return fail(DecideProposals, "no-site", { uri });
  const contentsUri = addressOf(`${site.uri}/${CONTENTS}`);
  if (!mayWrite(ctx, site.uri) || !mayWrite(ctx, `${site.uri}/${CONTENTS}`))
    return fail(DecideProposals, "read-only", { uri });
  assertWhole(ctx, site.project);
  const sites = sitesOf(workspace);
  let { accept, refuse = [] } = input;
  if (!accept && !input.refuse) {
    const { now, proposals } = await sites.proposals(site);
    if (!proposals.length) return fail(DecideProposals, "none", {});
    const { say } = now;
    const ticked = await sites.health.ticked(now);
    const left = proposals.map((p) => p.id).filter((id) => !ticked.includes(id));
    const { choice } = await ask(ctx, {
      title: say("decide.title", { site: now.contents.title || site.name }),
      message: say("decide.message", { ticked: ticked.length, left: left.length }),
      choices: [
        ...(ticked.length
          ? [{ id: "ok", label: say("decide.do"), variant: "primary" as const }]
          : []),
        ...(left.length
          ? [{ id: "drop", label: say(ticked.length ? "decide.drop" : "decide.only") }]
          : []),
        { id: "cancel", label: say("cancel") },
      ],
    });
    if (choice !== "ok" && choice !== "drop") return { cancelled: true as const };
    accept = ticked;
    if (choice === "drop") refuse = left;
  }
  const accepted = new Set((accept ?? []).filter((id) => !refuse.includes(id)));
  const write = await inTurn(workspace, site.uri, async () => {
    const { proposals } = await sites.proposals(site);
    const known = new Set(proposals.map((p) => p.id));
    const missing = [...accepted, ...refuse].find((id) => !known.has(id));
    if (missing !== undefined) return fail(DecideProposals, "gone", { id: missing });
    const done = proposals.filter((p) => accepted.has(p.id));
    const topics = done.filter((p) => p.kind === "topic");
    const added: string[] = [];
    if (topics.length) {
      const before = (await textAt(workspace, `${site.uri}/${CONTENTS}`)) ?? "";
      const { mount, path } = workspace.resource(addressOf(site.uri));
      const names: string[] = [];
      for await (const { name } of mount.require(ProjectFiles).files.list(`/${path}`))
        names.push(name);
      let text = before;
      for (const { title, description } of topics) {
        const made = edit(text, { do: "add", title, page: true }, names);
        if ("refused" in made) return fail(DecideProposals, "many", {});
        const said = made.at && edit(made.text, { do: "describe", at: made.at, description });
        text = said && "text" in said ? said.text : made.text;
      }
      const files = new Set(parseContents(before).pages.map((p) => p.file));
      added.push(...parseContents(text).pages.flatMap((p) => (files.has(p.file) ? [] : [p.file])));
      if (caller) ctx.get(Access).assert(contentsUri, "write", { caller });
      await workspace.resource(contentsUri).requireFor(FileContent, caller).write(text);
    }
    return sites.decide(
      site,
      {
        topics,
        links: done.filter((p) => p.kind === "link"),
        claims: done.filter((p) => p.kind === "claim"),
      },
      { refused: refuse, added, by: doerOf(ctx), ...(caller && { caller }) },
    );
  });
  if (!write || !(await sites.model())) return {};
  const say = await sayIn(workspace);
  const { title } = await sites.contents(site);
  const started = await sites.start(
    say("job.write", { site: title || site.name }),
    { site: site.uri, mode: "write" },
    ctx.get(SiteJobs),
  );
  if ("job" in started) return started;
  // the one that runs may be past them
  sites.later(site);
  return { job: started.busy };
}

// ---- a page given ----------------------------------------------------------------------------

interface Given {
  uri?: string | undefined;
  title: string;
  text: string;
  sources: Quoted[];
  ask?: boolean | undefined;
}

/** Asks which site a page goes to, of those the caller may write to, and for its title. */
async function placeFor(ctx: Ctx, say: Say, { uri, title, sources }: Given) {
  const found = await overview(ctx.workspace, { may: (u) => rights(ctx, u), stops: () => false });
  const own = found.filter((site) => mayWrite(ctx, plainUri(site.uri)));
  const places = await Promise.all(own.map((site) => siteFor(ctx, site.uri)));
  /** Whether the site is in the project of all the files cited: another may not cite them. */
  const cites = (site?: SitePlace) =>
    sources.every((q) => plainUri(q.uri).startsWith(`${site?.project}/`));
  const listed = own.filter((site, i) => (uri === undefined ? cites(places[i]) : site.uri === uri));
  if (!listed.length) return undefined;
  const { choice, values } = await ask(ctx, {
    title: say("page.add"),
    message: say("page.add.message"),
    inputs: [{ name: "title", label: say("contents.title"), value: title }],
    choices: [
      ...listed.slice(0, PICKED).map((site, i) => ({
        id: String(i),
        label: say("page.add.to", { site: site.title }),
        ...(i === 0 && { variant: "primary" as const }),
      })),
      { id: "cancel", label: say("cancel") },
    ],
  });
  const site = listed[Number(choice)];
  return site ? { uri: site.uri, title: String(values.title ?? "") } : ("cancelled" as const);
}

async function addPage(ctx: Ctx, given: Given) {
  const { workspace, caller } = ctx;
  const { text, sources } = given;
  const say = await sayIn(workspace);
  let { uri, title } = given;
  if (given.ask ?? uri === undefined) {
    const at = uri === undefined ? undefined : await siteFor(ctx, uri);
    if (uri !== undefined && !at) return fail(AddPage, "no-site", { uri });
    const placed = await placeFor(ctx, say, { ...given, uri: at && addressOf(at.uri) });
    if (placed === "cancelled") return { cancelled: true as const };
    if (!placed) return uri ? fail(AddPage, "read-only", { uri }) : fail(AddPage, "no-sites", {});
    ({ uri, title } = placed);
  }
  if (uri === undefined) return fail(AddPage, "no-sites", {});
  const site = await siteFor(ctx, uri);
  if (!site) return fail(AddPage, "no-site", { uri });
  const contentsUri = addressOf(`${site.uri}/${CONTENTS}`);
  if (!mayWrite(ctx, site.uri) || !mayWrite(ctx, `${site.uri}/${CONTENTS}`))
    return fail(AddPage, "read-only", { uri });
  if (!sources.length) return fail(AddPage, "no-sources", {});
  const missing = numbersNamed(text).find((n) => n < 1 || n > sources.length);
  if (missing !== undefined) return fail(AddPage, "no-source", { number: missing });
  const { project } = site;
  const checked = await checkQuotes(workspace, { at: site.uri, project, quotes: sources, caller });
  if ("problem" in checked) return fail(AddPage, checked.problem, { uri: checked.uri });

  const sites = sitesOf(workspace);
  const file = await inTurn(workspace, site.uri, async () => {
    const before = (await textAt(workspace, `${site.uri}/${CONTENTS}`)) ?? "";
    const { mount, path } = workspace.resource(addressOf(site.uri));
    const names: string[] = [];
    for await (const { name } of mount.require(ProjectFiles).files.list(`/${path}`))
      names.push(name);
    const made = edit(before, { do: "add", title, page: true }, names);
    if ("refused" in made) return fail(AddPage, made.refused === "many" ? "many" : "title", {});
    const known = new Set(parseContents(before).pages.map((p) => p.file));
    const page = parseContents(made.text).pages.find((p) => !known.has(p.file));
    if (!page) return fail(AddPage, "many", {});
    const pageUri = addressOf(`${site.uri}/${page.file}`);
    const texts = pageTexts(say);
    const body = renderGiven({
      title: page.title,
      text,
      folder: site.folder,
      facts: checked.facts,
      texts,
    });
    if (caller)
      for (const u of [pageUri, contentsUri]) ctx.get(Access).assert(u, "write", { caller });
    // the page first: listed without it, the next run would write it from the site's files
    await workspace.resource(pageUri).requireFor(FileContent, caller).write(body);
    await workspace.resource(contentsUri).requireFor(FileContent, caller).write(made.text);
    await sites.given(site.uri, page.file, body, texts.sources);
    await sites.note(site, doerOf(ctx), (say, contents) => [
      say("log.given", { page: pagesNamed(contents, [page.file]) }),
    ]);
    return page.file;
  });
  if (await isNotebooks(workspace, site)) {
    const [contents, { pages }] = await Promise.all([sites.contents(site), sites.state(site.uri)]);
    await asNotebooks(workspace, site, contents, Object.keys(pages), caller);
  }
  return { uri: addressOf(`${site.uri}/${file}`) };
}

/** What a contents page says that cannot be followed, in words. */
export const problemsOf = (say: Say, problems: ReturnType<typeof parseContents>["problems"]) =>
  problems.map(({ line, problem, text }) => say(`problem.${problem}`, { line, text }));
