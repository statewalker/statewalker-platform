// The notes-export fragment's runtime half (statewalker-root#831, N4), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): what the old apps/notes demo
// installed from its catalog while running. It adds an Export action to the notes view through
// notes' actions point, keeps each export (stamped with the version that made it) in its server
// part, reached only through its `Exports` adapter, and shows them in an Exports view, which
// reloads on the typed change the server part announces; agents export and list through its
// commands. `export-slowly` exports as a job of its caller's (statewalker/statewalker-root#881):
// the server part's Workflow (workflow.ts) takes the notes in batches, each a step; system.jobs
// follows and cancels it, and the export its last step keeps reloads the Exports view. Its
// contributions are data (an array). It never imports the server part (src/server.ts, the
// `./server` entry): the host pairs the two halves. No client half: the view's tab is its view
// type's.

import {
  adapter,
  command,
  defineFragment,
  forward,
  provide,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import { NOTES_TYPE, NoteActions, Notes } from "@statewalker/fragment.notes/api";
import { OpenJob } from "@statewalker/system.jobs/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  EXPORTS_TYPE,
  EXPORTS_VIEW,
  ExportNotes,
  ExportSlowly,
  Exports,
  ExportsChanged,
  ID,
  ListExports,
  ShowExports,
  VERSION,
} from "./api.js";

export default defineFragment({
  id: ID,
  title: "Notes Export",
  requires: [Notes, L10n, Views],
  contributes: [
    // the exports, as the caller: an export job is the caller's; an export is stamped with this
    // version by the server part
    adapter(Exports, forward("list", "add", "exportJob")),

    // the notes view's Export button, run as the view's connection's caller
    provide(NoteActions, {
      level: "workspace",
      title: "Export",
      create: () => ({
        run: async (notes, ctx) => {
          await ctx.get(Exports).add(notes);
          // the view's context translates the notes fragment's texts: this message is ours
          const t = await ctx.get(L10n).translator(ID);
          return { message: t("exported", "Exported {count} notes", { count: notes.length }) };
        },
      }),
    }),

    command(ExportNotes, async (ctx) => {
      const notes = await ctx.get(Notes).list();
      const made = await ctx.get(Exports).add(notes);
      return { id: made.id, count: notes.length, version: made.version };
    }),
    command(ExportSlowly, async (ctx, { batch = 10, delay_ms = 0 }) => {
      const notes = await ctx.get(Notes).list();
      const count = notes.length;
      const title = await ctx.t("job.title", "Export {count} notes", { count });
      // the version that makes the export, stamped on it
      const version = VERSION;
      // a job of the caller's: theirs to follow and cancel (system.jobs)
      const job = await ctx.get(Exports).exportJob(title, {
        notes,
        batch,
        delayMs: delay_ms,
        version,
        // its log in the interface language
        texts: {
          batch: await ctx.t("job.batch", "Notes {from} to {to} of {total}"),
          done: await ctx.t("job.done", "Exported {count} notes"),
        },
      });
      return { job };
    }),
    command(ListExports, async (ctx) => ({ exports: await ctx.get(Exports).list() })),
    command(
      ShowExports,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: EXPORTS_VIEW, type: EXPORTS_TYPE }),
      }),
      { menu: { menu: "view", group: "notes", order: 4, icon: "download" } },
    ),

    viewType({
      type: EXPORTS_TYPE,
      title: "Exports",
      icon: "download",
      // under the notes it exports: both keep their width
      place: [
        { beside: NOTES_TYPE, side: "below" },
        { zone: "aside", width: 360 },
      ],
      on: [ExportsChanged],
      data: ["exports", "empty", "exportNow", "exportJob", "error"],
      async load(object, ctx) {
        const exports = await ctx.get(Exports).list();
        object.data.exportNow = await ctx.t("view.exportNow", "Export Now");
        object.data.exportJob = await ctx.t("view.exportJob", "Export as a job");
        object.data.empty = exports.length ? "" : await ctx.t("view.empty", "No exports yet");
        object.data.exports = await Promise.all(
          exports.map(async ({ id, notes, version, at }) => ({
            id,
            summary: await ctx.t("view.summary", "{count} notes, version {version}, {at}", {
              count: notes.length,
              version,
              at: new Date(at).toISOString(),
            }),
          })),
        );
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
        async export({ ctx }) {
          await ctx.runtime.run(ExportNotes, {});
        },
        /** Starts an export job of the member's and opens their view of it (system.jobs': its
         * progress, its log and Cancel), where the runtime has system.jobs. */
        async exportJob({ ctx }) {
          const { job } = await ctx.runtime.run(ExportSlowly, {});
          await ctx.runtime.run(OpenJob, { job }).catch(() => {
            // no system.jobs here: the job runs all the same
          });
        },
      },
    }),
  ],
});
