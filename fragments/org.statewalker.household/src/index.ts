// An application installed into a workspace, without code of its own: the places it groups the views
// of other fragments into (`Perspective`). A view whose fragment does not run is left out.

import { defineFragment, STANDARD_PLACES, VIEW_GROUPS } from "@statewalker/core.sdk";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Household",
  application: {
    title: { en: "Household", fr: "Maison", de: "Haushalt", ru: "Дом", ar: "المنزل" },
    icon: "house",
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
        ...STANDARD_PLACES.notes,
        views: [
          { command: "org.statewalker.notes/show", place: { zone: "side" } },
          { command: "org.statewalker.todos/show", place: { zone: "side" } },
          VIEW_GROUPS.aboutFile,
        ],
      },
      // the chats and what waits for a yes: not what is made for large piles of documents
      {
        ...STANDARD_PLACES.assistant,
        takes: [],
        views: ["org.statewalker.chat/sessions", "org.statewalker.chat/reviews"],
      },
      {
        ...STANDARD_PLACES.sharing,
        takes: [],
        views: [
          "system.members/show",
          "org.statewalker.folder-sync/show",
          "org.statewalker.matrix/show",
        ],
      },
    ],
  },
});
