// The upgrade test passes on a fragment that keeps its data, and fails on those that lose it.

import { fragmentPackage, testHost, upgradeKeeps } from "@statewalker/core.host.node/testing";
import { type AnyFragment, defineServer, type ServerOf, withServer } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test } from "vitest";
import { Add, Count, type CounterApi, Show, Uses } from "../src/api.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));
const use = {
  write: (app: { run(c: { id: string }): Promise<unknown> }) => app.run(Add),
  read: (app: { run(c: { id: string }): Promise<unknown> }) => app.run(Count),
};
const view = { open: Show, shows: (model: { count: number }) => model.count === 1 };

/** The same fragment, whose server part keeps the count under another name. */
const renamed = { total: s.integer({ default: 0 }) };
const other: AnyFragment = withServer(
  { ...fragment, server: undefined, version: undefined } as AnyFragment,
  defineServer(
    {
      count: ({ state }) => state.get("total"),
      uses: () => 0,
      add: ({ state }) => {
        state.put("total", state.get("total") + 1);
        return state.get("total");
      },
    } satisfies ServerOf<CounterApi, typeof renamed>,
    { state: renamed },
  ),
  { version: "2.0.0" },
);

test("a fragment that keeps its data passes, its open view with it", () =>
  upgradeKeeps([fragment], { ...use, view }));

test("one whose new version reads other data fails", async () => {
  await expect(upgradeKeeps([other], { ...use, from: [fragment] })).rejects.toThrow(
    'The upgrade lost data: it was {"count":1}, and is now {"count":0}',
  );
});

test("data in a variable of a module is found lost on the archive, whose code is loaded anew", async () => {
  const upgrade = upgradeKeeps([fragment], { write: use.write, read: (app) => app.run(Uses) });
  if (testHost === "archive") await expect(upgrade).rejects.toThrow("The upgrade lost data");
  else await upgrade;
});

test("one whose view shows something else, or that writes nothing, fails", async () => {
  await expect(
    upgradeKeeps([fragment], { ...use, view: { ...view, shows: () => false } }),
  ).rejects.toThrow(/does not show the data: \{.*"count":1/);
  await expect(upgradeKeeps([fragment], { ...use, write: async () => {} })).rejects.toThrow(
    /writes nothing that it reads/,
  );
});
