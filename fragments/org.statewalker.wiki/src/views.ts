// The wiki viewer (sandclaw's wiki-viewer in one view), one per member: the wikis, an ask field,
// the answer with its citations, a cited section's text, and the member's saved answers and
// reports. It loads as the member it was opened for (`params.user`, `params.wikis`: the wikis as
// they saw them); an action acts as its caller. One component of the
// client half draws it; its actions run the wiki's commands, and a failure shows as `status`.

import {
  type Ctx,
  resultView,
  type ViewDeclaration,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { streamKey, throttled } from "@statewalker/fragment.assistant/api";
import { GetBlock, SEARCH_HITS } from "@statewalker/fragment.search/api";
import { AddPage } from "@statewalker/fragment.sites/api";
import { MODEL_SETTINGS } from "@statewalker/system.agents/api";
import { missingModel, modelMoves } from "@statewalker/system.agents/no-model";
import { OpenResource, ProjectChanges } from "@statewalker/system.files/api";
import { ShowSettings } from "@statewalker/system.workbench/api";
import {
  type Answer,
  Ask,
  type Citation,
  DeleteSnapshot,
  GetSnapshot,
  ListSnapshots,
  ListWikis,
  Reindex,
  SaveAnswer,
  SearchWiki,
  type Snapshot,
  SnapshotsChanged,
  WIKI_ANSWER,
  WIKI_TYPE,
  WIKI_VIEWER,
  WikiStore,
} from "./api.js";
import { whose } from "./find.js";
import { placeOf } from "./index-core.js";
import { nearest, numbered, saidOf } from "./keep.js";
import { type AskStep, onSteps } from "./steps.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Whether `user` only reads here (a viewer): their view leaves out what they may not do. */
const readsOnly = (ctx: Ctx, user: string) => {
  try {
    return !!user && ctx.runtime.member(user).level === "read";
  } catch {
    return false; // nobody's: the runtime's own view
  }
};

/** The citations the view shows now: the answer's and the open snapshot's. */
const citationsOf = (data: Record<string, unknown>): Citation[] => [
  ...((data.answer as Answer | null)?.citations ?? []),
  ...((data.result as Answer | null)?.citations ?? []),
  ...((data.snapshot as Snapshot | null)?.answers ?? []).flatMap((a) => a.citations),
];

/** Whether a site can keep an answer: where the application has the sites fragment. */
const keeps = (ctx: Ctx) => !!ctx.workspace.registry.command(AddPage.id);

/** The answer as a page of a site the caller picks: its citations rest on the words of their
 * sections, read as the caller. */
async function keep(ctx: Ctx, answer: Answer): Promise<string | undefined> {
  const sources = await Promise.all(
    answer.citations.map(async ({ uri, section, cite, snippet }) => {
      const { block } = await ctx.runtime.run(GetBlock, { uri, key: section });
      const words = nearest(block?.text ?? snippet, saidOf(answer.text, cite));
      return { uri, section, words };
    }),
  );
  const made = await ctx.runtime.run(AddPage, {
    title: answer.question,
    text: numbered(answer),
    sources,
  });
  return "uri" in made ? made.uri : undefined;
}

/** The wiki views open per workspace, and the change stream's subscription that marks them
 * stale (statewalker-platform#347). A file written, moved or deleted may add a wiki, drop one or
 * change its counts. The view loads as the runtime, which sees every wiki, so it is only marked
 * stale (`Views.update`, never a reload: a load after an action marks nothing), and its panel reads
 * its wikis again as its member (the `wikis` action), as git's history view does. */
const open = new WeakMap<Workspace, Set<string>>();

function watch(ctx: Ctx, id: string) {
  const { workspace } = ctx;
  let views = open.get(workspace);
  if (!views) {
    const known = new Set<string>();
    views = known;
    open.set(workspace, known);
    if (workspace.registry.has(ProjectChanges.id)) {
      const hub = ctx.get(Views);
      ctx.get(ProjectChanges).subscribe((batch) => {
        for (const view of known)
          hub.update(view, { stale: batch.seq }).catch(() => known.delete(view)); // closed meanwhile
      });
    }
  }
  views.add(id);
}

/** What the viewer says while a question is at this step. */
const stepText = (ctx: Ctx, step: AskStep): Promise<string> => {
  if (step.step === "read")
    return ctx.t("viewer.reading", "Reading the sections found: {count}", { count: step.sections });
  return step.search === 1
    ? ctx.t("viewer.asking", "Searching the wikis…")
    : ctx.t("viewer.again", "Searching again: {words}", { words: step.words.join(" · ") });
};

/** The texts of an answer with its sources. */
const answerLabels = async (ctx: Ctx) => ({
  sources: await ctx.t("viewer.sources", "Sources"),
  show: await ctx.t("viewer.show", "Show"),
  open: await ctx.t("viewer.open", "Open"),
  lines: await ctx.t("viewer.lines", "lines {start}–{end}"),
  page: await ctx.t("viewer.page", "page {page}"),
  slide: await ctx.t("viewer.slide", "slide {slide}"),
  time: await ctx.t("viewer.time", "at {time}"),
  rows: await ctx.t("viewer.rows", "{sheet}, rows {start}–{end}"),
  notCovered: await ctx.t(
    "viewer.notCovered",
    "Documents not read: {count}. The answer says nothing of them.",
  ),
  noSource: await ctx.t(
    "viewer.noSource",
    "No source: this answer cites none of your documents, so check it before you use it. It can't be saved.",
  ),
  quoted: await ctx.t("viewer.quoted", "Quoted from the wikis, not answered."),
});

/** Why an answer only quotes, and what the view's member can do about it; null when a model
 * answers. */
const lacking = async (ctx: Ctx, params: { user?: unknown } | undefined) =>
  (await missingModel(ctx, String(params?.user ?? "")).catch(() => undefined)) ?? null;

/** The settings, where the owner chooses the model. */
const choose: NonNullable<ViewDeclaration["actions"]>[string] = async ({ ctx }) => {
  await ctx.runtime.run(ShowSettings, { group: MODEL_SETTINGS });
};

/** Shows a cited section's text, as the caller: one they may not read is not shown. */
const cite: NonNullable<ViewDeclaration["actions"]>[string] = async ({ object, input, ctx }) => {
  const found = citationsOf(object.data).find((c) => c.cite === input.cite);
  if (!found) return;
  const { block } = await ctx.runtime.run(GetBlock, { uri: found.uri, key: found.section });
  object.data.source = block ? { ...found, ...placeOf(block), text: block.text } : null;
};

export const views = () => [
  // what the wikis answered, where a call shows it: in a chat, a page, a tab
  resultView(Ask, {
    icon: "book-open",
    data: ["source", "labels", "reader", "missing"],
    async load(object, ctx, { args }) {
      object.data.title = args.question;
      object.data.source ??= null;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.missing = await lacking(ctx, object.params);
      object.data.labels = await answerLabels(ctx);
    },
    components: () => [{ id: "root", component: WIKI_ANSWER }],
    readerActions: ["cite"],
    actions: { cite, choose },
  }),
  // the sections found, drawn as what any search finds
  resultView(SearchWiki, {
    icon: "book-open",
    data: ["labels", "reader"],
    async load(object, ctx, { args, result }) {
      object.data.title = args.query;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = {
        ...(await answerLabels(ctx)),
        none: await ctx.t("viewer.nothing", "Nothing matches."),
      };
      object.data.result = {
        results: result.results.map(({ wiki, section, ...found }) => ({
          ...found,
          key: section,
          project: wiki,
        })),
      };
    },
    components: () => [{ id: "root", component: SEARCH_HITS }],
  }),
  viewType({
    type: WIKI_TYPE,
    // its tab (core.sdk puts the translated title in `data.title`)
    title: "Wiki",
    icon: "book-open",
    // a member's saved answers and reports, saved or deleted anywhere, reload their viewer
    on: [SnapshotsChanged, ...modelMoves()],
    data: [
      "wikis",
      "snapshots",
      "answer",
      "kept",
      "snapshot",
      "source",
      "busy",
      "step",
      "status",
      "labels",
      "stale",
      "reader",
      "keeps",
      "missing",
    ],
    async load(object, ctx) {
      const params = object.params as { user?: string; wikis?: unknown[] };
      object.data.wikis ??= params?.wikis ?? [];
      object.data.stale ??= 0;
      object.data.reader = readsOnly(ctx, String(params?.user ?? ""));
      object.data.keeps = keeps(ctx);
      object.data.missing = await lacking(ctx, params);
      watch(ctx, object.id);
      object.data.snapshots = await ctx.get(WikiStore).snapshots(String(params?.user ?? ""));
      object.data.answer ??= null;
      object.data.kept ??= false;
      object.data.snapshot ??= null;
      object.data.source ??= null;
      object.data.busy ??= false;
      object.data.step ??= "";
      object.data.status ??= "";
      object.data.labels = {
        ...(await answerLabels(ctx)),
        all: await ctx.t("viewer.all", "All wikis"),
        question: await ctx.t("viewer.question", "Ask the wikis"),
        ask: await ctx.t("viewer.ask", "Ask"),
        asking: await ctx.t("viewer.asking", "Searching the wikis…"),
        answer: await ctx.t("viewer.answer", "Answer"),
        saved: await ctx.t("viewer.saved", "Saved"),
        save: await ctx.t("viewer.save", "Save"),
        kept: await ctx.t("viewer.kept", "Saved: it is under Saved"),
        keep: await ctx.t("viewer.keep", "Add to a Site…"),
        delete: await ctx.t("viewer.delete", "Delete"),
        reindex: await ctx.t("viewer.reindex", "Index again"),
        none: await ctx.t(
          "viewer.none",
          "No wiki yet: every top-level folder of a project is one.",
        ),
        noSaved: await ctx.t("viewer.noSaved", "No saved answers or reports"),
        empty: await ctx.t("viewer.empty", "Ask a question to see an answer with its sources."),
        report: await ctx.t("viewer.report", "Report"),
        answerKind: await ctx.t("viewer.answerKind", "Answer"),
        documents: await ctx.t("viewer.documents", "{count} documents"),
        unread: await ctx.t("viewer.unread", "Files not read: {count}"),
        more: await ctx.t("viewer.more", "and {count} more"),
        kind: await ctx.t("viewer.kind", "holds no text"),
        scanned: await ctx.t("viewer.scanned", "its pages hold no text: scanned?"),
        recognizing: await ctx.t("viewer.recognizing", "its text is being recognized"),
        size: await ctx.t("viewer.size", "too large"),
        protected: await ctx.t("viewer.protected", "protected by a password"),
        unreadable: await ctx.t("viewer.unreadable", "its text can't be read here"),
        failed: await ctx.t("viewer.failed", "could not be put into an index"),
      };
    },
    components: () => [{ id: "root", component: WIKI_VIEWER }],
    readerActions: ["wikis", "ask", "cite", "open-snapshot"],
    actions: {
      choose,
      /** The wikis again, as the caller sees them. */
      async wikis({ object, ctx }) {
        try {
          object.data.wikis = (await ctx.runtime.run(ListWikis, {})).wikis;
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async ask({ object, input, ctx, flush }) {
        object.data.busy = true;
        object.data.step = "";
        // their role may have changed since the view was loaded
        object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
        object.data.snapshot = null;
        object.data.source = null;
        const steps = streamKey();
        const shown = throttled(flush);
        const stop = onSteps(ctx.workspace, whose(ctx), steps, async (step) => {
          object.data.step = await stepText(ctx, step);
          shown.push();
        });
        await flush();
        try {
          const wiki = String(input.wiki ?? "") || undefined;
          object.data.kept = false;
          object.data.answer = await ctx.runtime.run(Ask, {
            question: String(input.question ?? ""),
            ...(wiki ? { wiki } : {}),
            steps,
          });
          // the question brought their indexes up to date: their counts are new
          object.data.wikis = (await ctx.runtime.run(ListWikis, {})).wikis;
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          stop();
          shown.stop();
          object.data.step = "";
          object.data.busy = false;
        }
      },
      cite,
      async save({ object, ctx }) {
        const answer = object.data.answer as Answer | null;
        // pressed twice, or saved from another page of the member's
        if (!answer || object.data.kept) return;
        object.data.kept = true;
        try {
          await ctx.runtime.run(SaveAnswer, { answer });
          object.data.snapshots = (await ctx.runtime.run(ListSnapshots, {})).snapshots;
          object.data.status = "";
        } catch (e) {
          object.data.kept = false;
          object.data.status = failure(e);
        }
      },
      /** Keeps the answer as a page of a site, and opens it. */
      async keep({ object, ctx }) {
        const answer = object.data.answer as Answer | null;
        if (!answer || !keeps(ctx)) return;
        try {
          const uri = await keep(ctx, answer);
          object.data.status = "";
          if (uri) await ctx.runtime.run(OpenResource, { uri });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async "open-snapshot"({ object, input, ctx }) {
        try {
          object.data.snapshot = await ctx.runtime.run(GetSnapshot, { id: String(input.id) });
          object.data.source = null;
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async "delete-snapshot"({ object, input, ctx }) {
        try {
          const done = await ctx.runtime.run(DeleteSnapshot, { id: String(input.id) });
          if ("cancelled" in done) return;
          object.data.kept = false;
          if ((object.data.snapshot as Snapshot | null)?.id === input.id)
            object.data.snapshot = null;
          object.data.snapshots = (await ctx.runtime.run(ListSnapshots, {})).snapshots;
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      /** Opens a cited document in its editor. */
      async "open-source"({ object, input, ctx }) {
        try {
          await ctx.runtime.run(OpenResource, { uri: String(input.uri) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async reindex({ object, ctx }) {
        object.data.busy = true;
        try {
          await ctx.runtime.run(Reindex, {});
          object.data.wikis = (await ctx.runtime.run(ListWikis, {})).wikis;
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          object.data.busy = false;
        }
      },
    },
  }),
];
