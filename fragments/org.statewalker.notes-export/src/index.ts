// The notes-export fragment (statewalker-root#831, N4): what the old apps/notes demo installed
// from its catalog while running. It adds an Export action to the notes view through notes'
// actions point, keeps each export (stamped with the version that made it) in its own instance,
// and shows them in an Exports view; agents export and list through its commands. `export-slowly`
// exports as a job of its caller's (statewalker/statewalker-root#881): its Workflow (workflow.ts)
// takes the notes in batches, each a step; system.jobs follows and cancels it, and the Exports
// view reads again when it ends.

import {
  type CommandScope,
  command,
  defineFragment,
  Jobs,
  menu,
  provide,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { act, bind, column, list, row, text } from "@statewalker/core.kernel/a2ui";
import { type Note, NoteActions, Notes } from "@statewalker/fragment.notes/api";
import { OpenJob } from "@statewalker/system.jobs/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  EXPORTS_TYPE,
  EXPORTS_VIEW,
  ExportNotes,
  ExportSlowly,
  ID,
  ListExports,
  MAX_BATCH,
  MAX_DELAY_MS,
  ShowExports,
  VERSION,
} from "./api.js";
import { type Link, server } from "./server.js";
import { TEXTS, type TextKey } from "./texts.js";
import { ExportFlow } from "./workflow.js";

/** The fragment's texts in the interface language: `t(key, values)`. */
async function textsOf(workspace: Workspace) {
  const t = await workspace.require(L10n).translator(ID);
  return (key: TextKey, values?: Record<string, string | number>) => t(key, TEXTS[key], values);
}

/** The Exports view, if open, reads again. */
async function reloadExports(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(EXPORTS_VIEW))
    views.reload(EXPORTS_VIEW).catch(() => {
      // closed meanwhile
    });
}

/** Exports `notes`; the Exports view, if open, reads again. */
async function exportNotes(f: Link, workspace: Workspace, notes: Note[]) {
  const made = await f.server.add(notes, VERSION);
  await reloadExports(workspace);
  return made;
}

/** Starts an export job of the caller's: the notes as they are now, `batch` at a time. */
async function exportSlowly(
  f: Link,
  scope: CommandScope,
  { batch = 10, delay_ms = 0 }: { batch?: number; delay_ms?: number },
) {
  const t = await textsOf(scope.workspace);
  if (!Number.isInteger(batch) || batch < 1 || batch > MAX_BATCH)
    throw new Error(t("error.batch", { max: String(MAX_BATCH) }));
  if (!Number.isInteger(delay_ms) || delay_ms < 0 || delay_ms > MAX_DELAY_MS)
    throw new Error(t("error.delay", { max: String(MAX_DELAY_MS) }));
  const notes = await scope.workspace.require(Notes).list();
  const title = t("job.title", { count: notes.length });
  // a job of the caller's: theirs to follow and cancel (system.jobs)
  return f.for(scope.caller).server.exportJob(title, {
    notes,
    batch,
    delayMs: delay_ms,
    version: VERSION,
    // its log in the interface language
    texts: { batch: t("job.batch"), done: t("job.done") },
  });
}

export default defineFragment({
  id: ID,
  version: VERSION,
  title: "Notes Export",
  requires: [Notes, L10n, Views, Jobs],
  server,
  // its Workflow: an export as a job (statewalker/statewalker-root#881)
  bindings: { workflows: [{ name: "export", class: ExportFlow }] },
  // an export job that ends: the Exports view, if open, reads again
  start: ({ workspace }) =>
    workspace.require(Jobs).onChange(({ job, ended }) => {
      if (ended && job.fragment === ID)
        reloadExports(workspace).catch((e) => console.error(`${ID}: not reloaded:`, e));
    }),
  // where the page shows its view, and its tab (client.ts)
  client: { source: "client.ts", components: [] },
  contributes: (f) => [
    provide(NoteActions, {
      level: "workspace",
      title: "Export",
      create: (workspace) => ({
        run: async (notes) => {
          await exportNotes(f, workspace, notes);
          const t = await textsOf(workspace);
          return { message: t("exported", { count: notes.length }) };
        },
      }),
    }),
    command(
      ExportNotes,
      async ({ workspace }) => {
        const notes = await workspace.require(Notes).list();
        const made = await exportNotes(f, workspace, notes);
        return { id: made.id, count: notes.length, version: made.version };
      },
      "Export Notes",
    ),
    command(
      ExportSlowly,
      async (scope, input) => ({ job: await exportSlowly(f, scope, input ?? {}) }),
      "Export Notes as a Job",
    ),
    command(ListExports, async () => ({ exports: await f.server.list() }), "List Exports"),
    command(
      ShowExports,
      async ({ workspace }) => ({
        surfaceId: await workspace.require(Views).open({ id: EXPORTS_VIEW, type: EXPORTS_TYPE }),
      }),
      "Exports",
    ),
    menu(ShowExports, { menu: "view", title: "Exports", group: "5", icon: "download" }),
    viewType({
      type: EXPORTS_TYPE,
      data: ["title", "exports", "empty", "exportNow", "exportJob", "error"],
      async load(object, { workspace }) {
        const t = await textsOf(workspace);
        const exports = await f.server.list();
        object.data.title = t("view.title");
        object.data.exportNow = t("view.exportNow");
        object.data.exportJob = t("view.exportJob");
        object.data.empty = exports.length ? "" : t("view.empty");
        object.data.exports = exports.map((e) => ({
          id: e.id,
          summary: t("view.summary", {
            count: e.notes.length,
            version: e.version,
            at: new Date(e.at).toISOString(),
          }),
        }));
      },
      components: () => [
        column("root", ["title", "empty", "exports", "buttons"]),
        text("title", bind("/title"), "h4"),
        text("empty", bind("/empty"), "caption"),
        list("exports", "item", "/exports"),
        row("item", ["item.summary"]),
        text("item.summary", bind("summary")),
        row("buttons", ["export", "exportJob"]),
        ...act("export", bind("/exportNow"), "export"),
        ...act("exportJob", bind("/exportJob"), "exportJob"),
      ],
      actions: {
        async export({ scope }) {
          await scope.runtime.run(ExportNotes, {});
        },
        /** Starts an export job of the member's and opens their view of it (system.jobs': its
         * progress, its log and Cancel), where the runtime has system.jobs. */
        async exportJob({ scope }) {
          const { job } = await scope.runtime.run(ExportSlowly, {});
          await scope.runtime.run(OpenJob, { job }).catch(() => {
            // no system.jobs here: the job runs all the same
          });
        },
      },
    }),
  ],
});
