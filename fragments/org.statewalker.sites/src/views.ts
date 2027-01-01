// The Sites view, one per member (`params.user`): a row for each site they may read, with its most
// urgent state and one button for it, and New Site. All else is in the explorer's menu on the
// site's files. A viewer's page only reads: the runtime refuses every action of a view there, so
// their rows have no buttons.

import { Access, type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import { MODEL_SETTINGS } from "@statewalker/system.agents/api";
import { missingModel, modelMoves } from "@statewalker/system.agents/no-model";
import { OpenResource } from "@statewalker/system.files/api";
import { CancelJob } from "@statewalker/system.jobs/api";
import { noticeOf, ShowSettings, Workbench } from "@statewalker/system.workbench/api";
import {
  CONTENTS_TYPE,
  EditContents,
  type EditInput,
  NewSite,
  ReadSite,
  ShowContents,
  SITES_TYPE,
  SitesChanged,
  SOURCES,
  type SourceRow,
  TOPICS,
  type TopicRow,
  WEBSITE,
  WEBSITE_TYPE,
  type WebPage,
  WriteSite,
} from "./api.js";
import { problemsOf, whose } from "./commands.js";
import { CONTENTS } from "./contents.js";
import { addressOf, countOf, siteAt, textAt } from "./corpus.js";
import { rowsOf } from "./edit.js";
import { type Asker, lineOf, overview, type SiteLine } from "./overview.js";
import { sayIn, sitesOf } from "./sites.js";
import { type Say, TEXTS, type TextKey } from "./texts.js";
import { hashOf } from "./words.js";

/** What a member may do here now; undefined once they are no longer one. */
function memberOf(ctx: Ctx, user: string) {
  if (!user) return { level: "admin" as const, may: () => "admin" as const };
  try {
    const { level } = ctx.runtime.member(user);
    return { level, may: ctx.get(Access).ofMember?.(user) ?? (() => level) };
  } catch {
    return undefined;
  }
}

const askerOf = (member: NonNullable<ReturnType<typeof memberOf>>, user: string): Asker => ({
  may: member.may,
  stops: (starter) => member.level === "admin" || starter === user,
});

const detailOf = (say: Say, site: SiteLine) =>
  say(site.state === "writing" && !site.page ? "view.starting" : `view.${site.state}`, {
    page: site.page,
    at: site.at,
    pages: site.pages,
    count: site.state === "failed" ? site.failed : site.waiting,
  });

/** The one button of a site's row: the member's next step. */
function buttonOf(say: Say, site: SiteLine): { label: string; go: string; at: string }[] {
  if (["writing", "measuring", "checking"].includes(site.state))
    return site.job ? [{ label: say("view.stop"), go: "stop", at: site.job }] : [];
  if (site.writable && (site.failed || site.waiting))
    return [{ label: say(site.failed ? "view.again" : "view.write"), go: "write", at: site.uri }];
  return site.report ? [{ label: say("notice.report"), go: "open", at: site.report }] : [];
}

/** Tells a member what went wrong, with the button that its error gives (Choose a model). */
function tell(ctx: Ctx, error: unknown, user: string | undefined): void {
  const { message, actions } = noticeOf(error);
  ctx
    .get(Workbench)
    .notify("error", message, { ...(user && { user }), ...(actions && { actions }) });
}

export const sitesType = viewType({
  type: SITES_TYPE,
  title: "Sites",
  icon: "globe",
  place: { zone: "side" },
  on: [SitesChanged, ...modelMoves()],
  data: ["labels", "make", "missing", "sites", "none", "status"],
  async load({ data, params }, ctx) {
    const user = String(params?.user ?? "");
    const say = await sayIn(ctx.workspace);
    const member = memberOf(ctx, user);
    const acts = !!member && member.level !== "read";
    const sites = member ? await overview(ctx.workspace, askerOf(member, user)) : [];
    data.labels = { new: say("view.new") };
    data.make = acts ? [{}] : [];
    // told before a site is named for nothing
    const missing = acts && (await missingModel(ctx, user).catch(() => undefined));
    data.missing = missing
      ? [
          {
            why: missing.why,
            choose: (missing.actions ?? []).slice(0, 1).map(({ label }) => ({ label })),
          },
        ]
      : [];
    data.sites = sites.map((site) => ({
      open: acts ? [{ title: site.title, uri: site.uri }] : [],
      name: acts ? [] : [{ title: site.title }],
      detail: detailOf(say, site),
      next: acts ? buttonOf(say, site) : [],
    }));
    data.none = sites.length ? "" : say(acts ? "view.none" : "view.none.read");
    data.status ??= "";
  },
  components: () => [
    column("root", ["make", "missing", "none", "sites", "status"]),
    list("missing", "lacks", "/missing"),
    column("lacks", ["why", "choose"]),
    text("why", bind("why"), "caption"),
    list("choose", "choice", "choose"),
    ...act("choice", bind("label"), "choose"),
    list("make", "new", "/make"),
    ...act("new", bind("/labels/new"), "new"),
    text("none", bind("/none"), "caption"),
    list("sites", "site", "/sites"),
    column("site", ["head", "detail"]),
    row("head", ["open", "name", "next"], { justify: "spaceBetween" }),
    list("open", "title", "open"),
    ...act("title", bind("title"), "open", { at: bind("uri") }, "borderless"),
    list("name", "plain", "name"),
    text("plain", bind("title")),
    list("next", "go", "next"),
    ...act("go", bind("label"), "go", { go: bind("go"), at: bind("at") }),
    text("detail", bind("detail"), "caption"),
    text("status", bind("/status"), "caption"),
  ],
  actions: {
    /** Asks for the new site's name and files in the workbench's dialog, WITHOUT waiting for the
     * answers: a view does nothing else while an action of it runs. */
    async new({ ctx }) {
      const user = whose(ctx);
      void ctx
        .command(NewSite)
        .settle({})
        .then((r) => {
          if (!("value" in r)) tell(ctx, r.error, user);
        });
    },
    /** The settings, where the owner chooses the model. */
    async choose({ ctx }) {
      await ctx.runtime.run(ShowSettings, { group: MODEL_SETTINGS });
    },
    /** The site's contents, to edit. */
    async open({ object, input, ctx }) {
      const r = await ctx.command(ShowContents).settle({ uri: String(input.at) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    go,
  },
});

/** A site's one button: stops its job, writes it, or opens its report. */
async function go({
  object,
  input,
  ctx,
}: {
  object: { data: Record<string, unknown> };
  input: Record<string, unknown>;
  ctx: Ctx;
}) {
  const at = String(input.at);
  const r =
    input.go === "stop"
      ? await ctx.command(CancelJob).settle({ job: at })
      : input.go === "write"
        ? await ctx.command(WriteSite).settle({ uri: at })
        : await ctx.command(OpenResource).settle({ uri: at });
  object.data.status = "value" in r ? "" : r.error.message;
}

/** The texts of the tree, which draws them itself. */
const TREE_TEXTS = (Object.keys(TEXTS) as TextKey[]).filter((k) => k.startsWith("contents."));

/** A site's contents, one view per member and site (`params`): the tree of its topics, drawn by
 * the client half, the files it is written from, and the site's one button. Every change is a
 * call of `edit`, which asks for what it needs in the workbench's dialog. */
export const contentsType = viewType({
  type: CONTENTS_TYPE,
  title: "Contents",
  icon: "list",
  place: { zone: "main" },
  on: [SitesChanged],
  data: [
    "labels",
    "heading",
    "detail",
    "next",
    "read",
    "acts",
    "topics",
    "sources",
    "when",
    "status",
  ],
  async load({ data, params }, ctx) {
    const { workspace } = ctx;
    const user = String(params?.user ?? "");
    const say = await sayIn(workspace);
    const member = memberOf(ctx, user);
    const place = await siteAt(workspace, addressOf(String(params?.site))).catch(() => undefined);
    const page = place && addressOf(`${place.uri}/${CONTENTS}`);
    const seen = !!page && !!member && member.may(page) !== "hidden";
    data.status ??= "";
    data.labels = {
      ...Object.fromEntries(TREE_TEXTS.map((k) => [k, say(k)])),
      page: say("contents.add.page"),
      text: say("contents.text"),
      sources: say("contents.sources"),
      change: say("contents.sources.change"),
    };
    if (!seen) {
      Object.assign(data, {
        heading: "",
        acts: [],
        next: [],
        read: [],
        topics: [],
        sources: [],
        when: [],
      });
      data.detail = say("view.none.read");
      return;
    }
    const [text = "", line, { contents, pages }] = await Promise.all([
      textAt(workspace, `${place.uri}/${CONTENTS}`),
      lineOf(workspace, place, askerOf(member, user)),
      sitesOf(workspace).status(place),
    ]);
    const acts = member.level !== "read" && line.writable;
    data.heading = say("contents.heading", { site: line.title });
    data.detail = detailOf(say, line);
    data.next = member.level === "read" ? [] : buttonOf(say, line);
    data.acts = acts ? [{ uri: page }] : [];
    const written = pages.some((p) => !["planned", "left"].includes(p.state));
    data.read = written && member.level !== "read" ? [{ label: say("action.read") }] : [];
    data.topics = rowsOf(text).map((x): TopicRow => {
      const state = pages.find((p) => p.page.file === x.file)?.state;
      return {
        at: x.id,
        depth: x.depth,
        title: x.title,
        description: x.description,
        ...(x.file && { uri: addressOf(`${place.uri}/${x.file}`) }),
        ...(state && state !== "current" && { state: say(`state.${state}`) }),
        ...(x.problem && {
          problem: problemsOf(say, [{ line: x.line + 1, problem: x.problem, text: x.title }])[0],
        }),
      };
    });
    const counts = await countOf(workspace, place, contents.sources, () =>
      workspace.publish(SitesChanged, {}),
    );
    data.sources = contents.sources.map(
      (source, i): SourceRow => ({
        source,
        files: counts
          ? say(source.startsWith("!") ? "contents.source.leaves" : "contents.source.takes", {
              count: counts[i],
            })
          : "",
      }),
    );
    const other = contents.onChange === "mark" ? "rewrite" : "mark";
    data.when = [
      { text: say(`contents.when.${contents.onChange}`), to: say(`contents.when.to.${other}`) },
    ];
  },
  components: () => [
    column("root", [
      "head",
      "detail",
      "status",
      "tree",
      "acts",
      "read",
      "files",
      "sources",
      "when",
    ]),
    row("head", ["heading", "next"], { justify: "spaceBetween" }),
    text("heading", bind("/heading"), "h4"),
    list("next", "go", "/next"),
    ...act("go", bind("label"), "go", { go: bind("go"), at: bind("at") }),
    text("detail", bind("/detail"), "caption"),
    text("status", bind("/status"), "caption"),
    { id: "tree", component: TOPICS },
    list("acts", "act", "/acts"),
    row("act", ["add", "change", "text"]),
    ...act("add", bind("/labels/page"), "edit", { do: "add" }),
    ...act("change", bind("/labels/change"), "edit", { do: "sources" }),
    ...act("text", bind("/labels/text"), "open", { at: bind("uri") }),
    list("read", "website", "/read"),
    ...act("website", bind("label"), "read"),
    text("files", bind("/labels/sources"), "h5"),
    { id: "sources", component: SOURCES },
    list("when", "rule", "/when"),
    column("rule", ["rule.text", "rule.acts"]),
    text("rule.text", bind("text"), "caption"),
    list("rule.acts", "rule.act", "/acts"),
    ...act("rule.act", bind("/when/0/to"), "edit", { do: "when" }),
  ],
  actions: {
    /** A change: it may ask first, so the view does not wait for it (it does nothing else while
     * an action of it runs). */
    async edit({ object, input, ctx }) {
      const user = whose(ctx);
      const {
        do: what,
        at,
        to,
        under,
        page,
      } = input as Record<string, string | undefined> & Pick<EditInput, "do" | "to">;
      void ctx
        .command(EditContents)
        .settle({
          uri: addressOf(String(object.params?.site)),
          do: what,
          ...(at !== undefined && { at }),
          ...(to !== undefined && { to }),
          ...(under !== undefined && { under: under === "yes" }),
          ...(page !== undefined && { page: page === "yes" }),
        })
        .then((r) => {
          if (!("value" in r)) tell(ctx, r.error, user);
        });
    },
    async read({ object, ctx }) {
      const uri = addressOf(String(object.params?.site));
      const r = await ctx.command(ReadSite).settle({ uri });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async open({ object, input, ctx }) {
      const r = await ctx.command(OpenResource).settle({ uri: String(input.at) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    go,
  },
});

const READER_TEXTS = (Object.keys(TEXTS) as TextKey[]).filter((k) => k.startsWith("reader."));

/** A site read as a website, one view per member and site: its state, and the frame of its own
 * address (the client half's `SiteReader`). The page serves the frame itself, reading the pages as
 * its member; from here come only which pages there are, and when to draw them again (`version`). */
export const websiteType = viewType({
  type: WEBSITE_TYPE,
  title: "Website",
  icon: "globe",
  place: { zone: "main" },
  on: [SitesChanged],
  data: ["title", "labels", "name", "detail", "next", "pages", "session", "version", "status"],
  async load({ data, params }, ctx) {
    const { workspace } = ctx;
    const user = String(params?.user ?? "");
    const uri = String(params?.site);
    const say = await sayIn(workspace);
    const member = memberOf(ctx, user);
    const place = await siteAt(workspace, addressOf(uri)).catch(() => undefined);
    data.status ??= "";
    data.labels = Object.fromEntries(READER_TEXTS.map((k) => [k, say(k)]));
    data.session = `site-${hashOf(`${workspace.id}\n${user}\n${uri}`)}`;
    if (!place || !member || member.may(addressOf(`${place.uri}/${CONTENTS}`)) === "hidden") {
      Object.assign(data, { name: "", next: [], pages: [], version: "" });
      data.detail = say("view.none.read");
      return;
    }
    const line = await lineOf(workspace, place, askerOf(member, user));
    const { pages } = await sitesOf(workspace).status(place);
    const listed: WebPage[] = [];
    const texts: string[] = [];
    for (const { page, state } of pages) {
      const at = addressOf(`${place.uri}/${page.file}`);
      if (state === "left" || member.may(at) === "hidden") continue;
      const text = await textAt(workspace, `${place.uri}/${page.file}`);
      if (text === undefined) continue;
      listed.push({ title: page.title, file: page.file, uri: at });
      texts.push(page.title, text);
    }
    data.name = line.title;
    data.title = `${data.title}: ${line.title}`;
    data.detail = detailOf(say, line);
    data.next = member.level === "read" ? [] : buttonOf(say, line);
    data.pages = listed;
    data.version = hashOf(texts.join("\n"));
  },
  components: () => [
    column("root", ["head", "status", "site"]),
    row("head", ["detail", "next"], { justify: "spaceBetween" }),
    text("detail", bind("/detail"), "caption"),
    list("next", "go", "/next"),
    ...act("go", bind("label"), "go", { go: bind("go"), at: bind("at") }),
    text("status", bind("/status"), "caption"),
    { id: "site", component: WEBSITE },
  ],
  actions: { go },
});
