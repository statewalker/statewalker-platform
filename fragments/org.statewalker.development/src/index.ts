// An application installed into a workspace, without code of its own: the places it groups the views
// of other fragments into (`Perspective`). A view whose fragment does not run is left out.

import { defineFragment, STANDARD_PLACES, VIEW_GROUPS } from "@statewalker/core.sdk";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Development",
  application: {
    title: {
      en: "Development",
      fr: "Développement",
      de: "Entwicklung",
      ru: "Разработка",
      ar: "التطوير",
    },
    icon: "hammer",
    places: [
      {
        ...STANDARD_PLACES.development,
        views: [
          "system.explorer/show-explorer",
          "org.statewalker.git/show",
          "org.statewalker.preview/show",
          "org.statewalker.build/show",
          "org.statewalker.build-tests/show",
          "org.statewalker.search/show",
          VIEW_GROUPS.aboutFile,
          VIEW_GROUPS.scripts,
        ],
      },
      {
        ...STANDARD_PLACES.assistant,
        takes: [],
        views: ["org.statewalker.chat/sessions", "org.statewalker.chat/reviews"],
      },
      STANDARD_PLACES.activity,
      {
        ...STANDARD_PLACES.sharing,
        takes: [],
        views: ["system.members/show", "org.statewalker.folder-sync/show"],
      },
    ],
  },
});
