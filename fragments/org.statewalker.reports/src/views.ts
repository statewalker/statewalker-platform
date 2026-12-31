// The Reports view: what can be made of a collection, what is being made, and the reports there
// are. The page asks for all of it with commands, as its member (../client/client.tsx): the view's
// data holds only the texts.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import { REPORTS_PANEL, REPORTS_TYPE, ReportsChanged } from "./api.js";

const readsOnly = (ctx: Ctx, user: string) => {
  try {
    return !!user && ctx.runtime.member(user).level === "read";
  } catch {
    return false; // nobody's: the runtime's own view
  }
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
    on: [ReportsChanged],
    data: ["reader", "rev", "labels"],
    async load(object, ctx) {
      // another one with each change: the page asks again
      object.data.rev = Number(object.data.rev ?? 0) + 1;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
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
        again: await ctx.t("view.again", "Make again"),
        loading: await ctx.t("view.loading", "Loading…"),
      };
    },
    components: () => [{ id: "root", component: REPORTS_PANEL }],
  }),
];
