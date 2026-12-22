// A connection view (`<view>@<client>`, statewalker/statewalker-root#909) is this page's own state
// of a view it shows, read by that view's components, never a panel. Gate pass 1 of
// statewalker-platform#473: an id that merely holds an `@` (an editor of `logo@2x.png`, a file
// under `node_modules/@types`) is a panel as before.

import { expect, it } from "vitest";
import { isOwnConnectionView } from "../../src/shell/surfaces.js";

const shown = new Set(["explorer", "editor:resource://notes/logo"]);
const has = (id: string) => shown.has(id);

it("is this page's own view of a surface it shows, under its client id or its user's", () => {
  expect(isOwnConnectionView("explorer@page-ab12", "page-ab12", has)).toBe(true);
  expect(isOwnConnectionView("explorer@alice/page-ab12", "page-ab12", has)).toBe(true);
  expect(isOwnConnectionView("explorer@alice@x.org/page-ab12", "page-ab12", has)).toBe(true);
});

it("is not an editor whose file name holds an @, nor another page's view", () => {
  expect(isOwnConnectionView("editor:resource://notes/logo@2x.png", "page-ab12", has)).toBe(false);
  expect(
    isOwnConnectionView(
      "editor:resource://p/node_modules/@types/node/index.d.ts",
      "page-ab12",
      has,
    ),
  ).toBe(false);
  expect(isOwnConnectionView("explorer@alice/page-zz99", "page-ab12", has)).toBe(false);
  expect(isOwnConnectionView("explorer", "page-ab12", has)).toBe(false);
});
