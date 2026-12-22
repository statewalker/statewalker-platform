// A view type's typed changes (`viewType({ on })`, statewalker-platform#554): a token reloads
// every open object of the type; `changeWhen(Token, filter)` only those its filter picks from the
// change's payload and the object's params. The hub decides with `reloadsOn`.

import { expect, test } from "vitest";
import { changeToken, changeWhen, viewType } from "../src/index.js";
import { reloadsOn, type ViewType } from "../src/views.js";

const RunsChanged = changeToken<{ run?: string }>("test/runs-changed");
const Other = changeToken("test/other");

const declared = viewType({
  type: "test/debug",
  on: [Other, changeWhen(RunsChanged, (p, params) => !p.run || p.run === params.run)],
  data: [],
  components: () => [],
}) as unknown as ViewType;

test("a token is kept as its id, a filtered change as its id and its filter", () => {
  expect(declared.on?.[0]).toBe(Other.id);
  expect(declared.on?.[1]).toMatchObject({ change: RunsChanged.id });
});

test("a filtered change reloads the objects its filter picks; a token every one", () => {
  const params = { run: "a" };
  expect(reloadsOn(declared.on, RunsChanged.id, { run: "a" }, params)).toBe(true);
  expect(reloadsOn(declared.on, RunsChanged.id, { run: "b" }, params)).toBe(false);
  expect(reloadsOn(declared.on, RunsChanged.id, {}, params)).toBe(true);
  expect(reloadsOn(declared.on, Other.id, {}, params)).toBe(true);
  expect(reloadsOn(declared.on, "test/unknown", {}, params)).toBe(false);
});
