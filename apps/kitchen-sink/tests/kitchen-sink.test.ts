// The kitchen sink holds every fragment of the platform but those named here, each with its
// languages, and its samples are the files its page writes into a new workspace.

import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vitest";
import { kitchenSinkApp } from "../application.ts";
import { catalog } from "../catalog.ts";
import { root } from "../scripts/build.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };

/** The fragments that are not for people to work with. */
const LEFT_OUT = {
  "org.statewalker.hello": "an example to start a fragment from",
  "org.statewalker.tally": "an example of a fragment that keeps state",
  "org.statewalker.planner": "an example of tools for an agent",
  "org.statewalker.sandbox": "a trial of scripts in a frame",
  "org.statewalker.extractions": "only functions for other code: it has no command or view yet",
};

const folder = join(root, "../../fragments");
const all = readdirSync(folder).filter(
  (id) => existsSync(join(folder, id, "package.json")) && !/\.l10n-/.test(id),
);

test("every fragment is in it, or is named as left out", () => {
  expect([...kitchenSinkApp.fragments, ...Object.keys(LEFT_OUT)].sort()).toEqual([...all].sort());
  expect(catalog.applications.get(kitchenSinkApp.id)).toBe(kitchenSinkApp);
  for (const id of kitchenSinkApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
});

test("every fragment with texts has its languages", () => {
  const missing = kitchenSinkApp.fragments.filter(
    (id) => existsSync(join(folder, id, "src/l10n")) && !catalog.fragments.has(`${id}.l10n`),
  );
  expect(missing).toEqual([]);
});

test("the list of samples names every sample file", () => {
  const dir = `${root}web/assets/samples`;
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)));
  expect([...samples].sort()).toEqual(files.filter((f) => f !== "index.json").sort());
});
