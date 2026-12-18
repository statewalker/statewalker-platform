// The wiki viewer (sandclaw's wiki-viewer in one view), one per member: the wikis, an ask field,
// the answer with its citations, a cited section's text, and the member's saved answers and
// reports. It loads as the member it was opened for (`params.user`, `params.wikis`: the wikis as
// they saw them); an action acts as its caller. One component of the
// client half draws it; its actions run the wiki's commands, and a failure shows as `status`.

import { viewType } from "@statewalker/core.kernel";
import { GetBlock } from "@statewalker/fragment.search/api";
import { OpenResource } from "@statewalker/system.files/api";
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
  type Snapshot,
  WIKI_TYPE,
  WIKI_VIEWER,
} from "./api.js";
import { textsOf } from "./find.js";
import type { Link } from "./server.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** The citations the view shows now: the answer's and the open snapshot's. */
const citationsOf = (data: Record<string, unknown>): Citation[] => [
  ...((data.answer as Answer | null)?.citations ?? []),
  ...((data.snapshot as Snapshot | null)?.answers ?? []).flatMap((a) => a.citations),
];

export const views = (f: Link) => [
  viewType({
    type: WIKI_TYPE,
    data: [
      "title",
      "wikis",
      "snapshots",
      "answer",
      "snapshot",
      "source",
      "busy",
      "status",
      "labels",
    ],
    async load(object, scope) {
      const t = await textsOf(scope.workspace);
      const params = object.params as { user?: string; wikis?: unknown[] };
      object.data.title = t("viewer.title", "Wiki");
      object.data.wikis ??= params?.wikis ?? [];
      object.data.snapshots = await f.server.snapshots(String(params?.user ?? ""));
      object.data.answer ??= null;
      object.data.snapshot ??= null;
      object.data.source ??= null;
      object.data.busy ??= false;
      object.data.status ??= "";
      object.data.labels = {
        all: t("viewer.all", "All wikis"),
        question: t("viewer.question", "Ask the wikis"),
        ask: t("viewer.ask", "Ask"),
        asking: t("viewer.asking", "Searching the wikis…"),
        answer: t("viewer.answer", "Answer"),
        saved: t("viewer.saved", "Saved"),
        save: t("viewer.save", "Save"),
        sources: t("viewer.sources", "Sources"),
        show: t("viewer.show", "Show"),
        open: t("viewer.open", "Open"),
        delete: t("viewer.delete", "Delete"),
        reindex: t("viewer.reindex", "Index again"),
        none: t("viewer.none", "No wiki yet: every top-level folder of a project is one."),
        noSaved: t("viewer.noSaved", "No saved answers or reports"),
        empty: t("viewer.empty", "Ask a question to see an answer with its sources."),
        report: t("viewer.report", "Report"),
        answerKind: t("viewer.answerKind", "Answer"),
        lines: t("viewer.lines", "lines {start}–{end}"),
        documents: t("viewer.documents", "{count} documents"),
        quoted: t("viewer.quoted", "Quoted from the wikis: no model provider is set."),
      };
    },
    components: () => [{ id: "root", component: WIKI_VIEWER }],
    actions: {
      async ask({ object, input, scope }) {
        object.data.busy = true;
        object.data.snapshot = null;
        object.data.source = null;
        try {
          const wiki = String(input.wiki ?? "") || undefined;
          object.data.answer = await scope.runtime.run(Ask, {
            question: String(input.question ?? ""),
            ...(wiki ? { wiki } : {}),
          });
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        } finally {
          object.data.busy = false;
        }
      },
      /** Shows a cited section's text. */
      async cite({ object, input, scope }) {
        const found = citationsOf(object.data).find((c) => c.cite === input.cite);
        if (!found) return;
        // as the caller: a section they may not read is not shown
        const { block } = await scope.runtime.run(GetBlock, {
          uri: found.uri,
          key: found.section,
        });
        object.data.source = block
          ? { ...found, startLine: block.startLine, endLine: block.endLine, text: block.text }
          : null;
      },
      async save({ object, scope }) {
        const answer = object.data.answer as Answer | null;
        if (!answer) return;
        try {
          await scope.runtime.run(SaveAnswer, { answer });
          object.data.snapshots = (await scope.runtime.run(ListSnapshots, {})).snapshots;
          object.data.status = "";
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async "open-snapshot"({ object, input, scope }) {
        try {
          object.data.snapshot = await scope.runtime.run(GetSnapshot, { id: String(input.id) });
          object.data.source = null;
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async "delete-snapshot"({ object, input, scope }) {
        try {
          await scope.runtime.run(DeleteSnapshot, { id: String(input.id) });
          if ((object.data.snapshot as Snapshot | null)?.id === input.id)
            object.data.snapshot = null;
          object.data.snapshots = (await scope.runtime.run(ListSnapshots, {})).snapshots;
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      /** Opens a cited document in its editor. */
      async "open-source"({ object, input, scope }) {
        try {
          await scope.runtime.run(OpenResource, { uri: String(input.uri) });
        } catch (e) {
          object.data.status = failure(e);
        }
      },
      async reindex({ object, scope }) {
        object.data.busy = true;
        try {
          await scope.runtime.run(Reindex, {});
          object.data.wikis = (await scope.runtime.run(ListWikis, {})).wikis;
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
