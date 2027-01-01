// An application installed into a workspace, without code of its own: the places it groups the views
// of other fragments into (`Perspective`). A view whose fragment does not run is left out.

import { defineFragment, STANDARD_PLACES, VIEW_GROUPS } from "@statewalker/core.sdk";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Research",
  application: {
    title: { en: "Research", fr: "Recherche", de: "Recherche", ru: "Исследования", ar: "البحث" },
    icon: "library",
    places: [
      {
        ...STANDARD_PLACES.files,
        views: [
          "system.explorer/show-explorer",
          "org.statewalker.search/show",
          "system.files/show-trash",
          VIEW_GROUPS.aboutFile,
        ],
      },
      {
        ...STANDARD_PLACES.assistant,
        views: [
          "org.statewalker.collections/show",
          "org.statewalker.chat/sessions",
          "org.statewalker.reports/show",
          "org.statewalker.wiki/show",
          "org.statewalker.sites/show",
          "org.statewalker.chat/reviews",
        ],
      },
      {
        ...STANDARD_PLACES.notes,
        views: [
          { command: "org.statewalker.notes/show", place: { zone: "side" } },
          { command: "org.statewalker.todos/show", place: { zone: "side" } },
          VIEW_GROUPS.aboutFile,
        ],
      },
      { ...STANDARD_PLACES.sharing, takes: [], views: ["system.members/show"] },
    ],
  },
});
