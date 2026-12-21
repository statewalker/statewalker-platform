// A setting set through the runtime's `Settings` (in any scope) reloads every open view object:
// any view may read a setting (the explorer's hidden files, the default editor, the language),
// so no command loops over `Views.list` and `reload` after setting one, and no view type has to
// declare it (statewalker/statewalker-root#1008).

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import {
  command,
  commandToken,
  defineFragment,
  Settings,
  setting,
  settingsGroup,
  Views,
  viewType,
} from "@statewalker/core.kernel";
import { test } from "vitest";
import { testApplication } from "../src/testing.js";

const ID = "org.example.mood";
const Show = commandToken(`${ID}/show`, {
  title: "Mood",
  access: "read",
  output: { type: "object", properties: { surfaceId: { type: "string" } } },
});
const SetMood = commandToken(`${ID}/set`, {
  title: "Set the mood",
  input: {
    type: "object",
    properties: {
      value: { type: "string", description: "The mood" },
      scope: { enum: ["workspace", "user"], description: "Where to set it" },
    },
    required: ["value"],
  },
  output: { type: "object" },
});

const mood = defineFragment({
  id: ID,
  version: "1.0.0",
  settings: { mood: "calm" },
  requires: [Views, Settings],
  contributes: () => [
    settingsGroup({ id: `${ID}/mood`, title: "Mood" }),
    setting({ key: "mood", group: `${ID}/mood`, title: "Mood", type: "string" }),
    command(Show, async (ctx) => ({
      surfaceId: await ctx.get(Views).open({ id: "mood", type: `${ID}/mood` }),
    })),
    // sets the setting and nothing else: no view is reloaded by hand
    command(SetMood, async (ctx, { value, scope }) => {
      const where = (scope ?? "workspace") as "workspace" | "user";
      await ctx.get(Settings).set(`${ID}/mood`, value, where, { caller: ctx.caller });
      return {};
    }),
    viewType({
      type: `${ID}/mood`,
      data: ["mood"],
      async load(object, ctx) {
        object.data.mood = await ctx.get(Settings).get(`${ID}/mood`);
      },
      components: () => [{ id: "root", component: "Text" }],
    }),
  ],
});

test("an open view shows a setting set after it opened, with no reload by hand", async () => {
  const app = await testApplication([mood], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(Show)) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.mood === "calm");
  // the user scope (the owner's profile), then this runtime's, which comes first
  await app.run(SetMood, { value: "bright", scope: "user" });
  await tab.until(() => tab.model(surfaceId).mood === "bright");
  await app.run(SetMood, { value: "dim" });
  await tab.until(() => tab.model(surfaceId).mood === "dim");
}, 60_000);
