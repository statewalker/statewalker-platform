// The Reports view: what can be made of a collection, what is being made, and the reports there
// are. The page asks for all of it with commands, as its member (../client/client.tsx): the view's
// data holds only the texts.

import { type Ctx, childUri, viewType } from "@statewalker/core.sdk";
import { MODEL_SETTINGS } from "@statewalker/system.agents/api";
import { missingModel, modelMoves } from "@statewalker/system.agents/no-model";
import { DocumentEditor } from "@statewalker/system.files/api";
import { ShowSettings } from "@statewalker/system.workbench/api";
import { FORMATS, REPORTS_PANEL, REPORTS_TYPE, ReportsChanged } from "./api.js";

const readsOnly = (ctx: Ctx, user: string) => {
  try {
    return !!user && ctx.runtime.member(user).level === "read";
  } catch {
    return false; // nobody's: the runtime's own view
  }
};

/** Whether something here makes files of a format from Markdown. */
const madeHere = ({ workspace }: Ctx, format: string) => {
  const root = workspace.storages()[0]?.root;
  return !!root && !!workspace.resource(childUri(root, `x.${format}`)).get(DocumentEditor)?.make;
};

export const views = () => [
  viewType({
    type: REPORTS_TYPE,
    title: "Reports",
    icon: "file-text",
    place: [
      { beside: "system.explorer/explorer", side: "tab" },
      { zone: "side", width: 360 },
    ],
    on: [ReportsChanged, ...modelMoves()],
    data: ["reader", "rev", "labels", "formats", "missing"],
    async load(object, ctx) {
      // another one with each change: the page asks again
      object.data.rev = Number(object.data.rev ?? 0) + 1;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      // told before anything is chosen or typed for nothing
      object.data.missing =
        (await missingModel(ctx, String(object.params?.user ?? "")).catch(() => undefined)) ?? null;
      object.data.formats = FORMATS.filter((format) => madeHere(ctx, format));
      object.data.labels = {
        collection: await ctx.t("view.collection", "Collection"),
        about: await ctx.t("view.about", "What it should be about (all, when empty)"),
        make: await ctx.t("view.make", "Make"),
        all: await ctx.t("view.all", "All reports"),
        none: await ctx.t("view.none", "No reports yet"),
        noCollections: await ctx.t(
          "view.noCollections",
          "A report is made from a collection of documents. View › Collections makes one.",
        ),
        making: await ctx.t("view.making", "being made"),
        failed: await ctx.t("view.failed", "Could not be made: {error}"),
        retry: await ctx.t("view.retry", "Try again"),
        remove: await ctx.t("view.remove", "Remove"),
        stop: await ctx.t("view.stop", "Stop"),
        outdated: await ctx.t("view.outdated", "its documents have changed"),
        unknown: await ctx.t("view.unknown", "its collection can't be read"),
        delete: await ctx.t("view.delete", "Delete"),
        again: await ctx.t("view.again", "Make again"),
        saveAs: await ctx.t("view.saveAs", "Save as an Office file"),
        docx: await ctx.t("view.docx", "Word document"),
        xlsx: await ctx.t("view.xlsx", "Excel workbook"),
        pptx: await ctx.t("view.pptx", "Presentation"),
        loading: await ctx.t("view.loading", "Loading…"),
      };
    },
    components: () => [{ id: "root", component: REPORTS_PANEL }],
    actions: {
      /** The settings, where the owner chooses the model. */
      async choose({ ctx }) {
        await ctx.runtime.run(ShowSettings, { group: MODEL_SETTINGS });
      },
    },
  }),
];
