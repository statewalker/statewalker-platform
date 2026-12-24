// The help fragment's test application: it, what it requires, and a fragment that adds to the
// help, with its French sidecar.

import {
  command,
  defineFragment,
  defineSidecar,
  provide,
  Views,
  viewType,
  withServer,
} from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { ANY_EDITOR, HelpSource } from "@statewalker/system.workbench/api";
import help from "../src/index.js";
import helpTexts from "../src/l10n/index.js";
import { server } from "../src/server.js";

export const GARDEN_VIEW = "test.garden/beds";
export const PLAIN_VIEW = "test.garden/plain";

/** Opens a view of a type, its id the type. */
export const OpenView = declare("test.garden").command("open", {
  title: "Open",
  access: "read",
  input: { type: s.string(), id: s.optional(s.string()) },
  output: s.object({}),
});

export const garden = defineFragment({
  id: "test.garden",
  contributes: [
    command(OpenView, async (ctx, { type, id = type }) => {
      await ctx.get(Views).open({ id, type });
      return {};
    }),
    ...[GARDEN_VIEW, PLAIN_VIEW].map((type) =>
      viewType({
        type,
        title: "Beds",
        data: [],
        components: () => [{ id: "root", component: "Column" }],
      }),
    ),
    provide(HelpSource, {
      level: "workspace",
      create: () => ({
        help: () => ({
          groups: [{ id: "garden", title: "Garden", order: 5 }],
          topics: [
            {
              id: "beds",
              group: "garden",
              title: "Beds",
              text: "A bed holds **plants**. See [watering](help:water).",
              keywords: ["plot"],
              views: [GARDEN_VIEW, ANY_EDITOR],
              related: ["compost"],
            },
            {
              id: "water",
              group: "garden",
              order: -1,
              title: "Watering",
              text: "Water each plant in the morning.",
              keywords: ["irrigation", "plot"],
            },
            { id: "compost", group: "garden", title: "Compost", text: "Leaves become soil." },
          ],
          terms: [
            {
              id: "plant",
              term: "Plant",
              definition: "What grows in a bed.",
              synonyms: ["seedling", "flower"],
            },
          ],
        }),
      }),
    }),
  ],
});

const gardenTexts = defineSidecar({
  of: garden.id,
  locales: {
    fr: {
      "help.groups.garden": "Jardin",
      "help.water.title": "Arrosage",
      "help.water.text": "Arrosez chaque plante le matin.",
      "help.water.keywords": "irrigation, eau",
      "help.terms.plant.term": "Plante",
      "help.terms.plant.definition": "Ce qui pousse.",
      "help.terms.plant.synonyms": "semis, fleur",
    },
  },
});

/** Another that adds to the help, whose source fails. */
export const broken = defineFragment({
  id: "test.broken",
  contributes: [
    provide(HelpSource, {
      level: "workspace",
      create: () => ({
        help: () => {
          throw new Error("broken");
        },
      }),
    }),
  ],
});

export const base = [l10n, workbench, withServer(help, server), helpTexts];
export const fragments = [...base, garden, gardenTexts];
