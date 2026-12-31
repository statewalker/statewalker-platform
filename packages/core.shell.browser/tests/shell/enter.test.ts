// @vitest-environment jsdom
// Enter in a view's one-line field presses the main button beside it.

import { expect, test } from "vitest";
import { besideField } from "../../src/shell/enter.js";

const field = (input = '<input data-slot="input" type="text">') =>
  `<div data-slot="field"><label>New</label>${input}</div>`;
const button = (variant: string, more = "") =>
  `<span><button data-slot="button" data-variant="${variant}" ${more}>Add</button></span>`;

function pressed(html: string) {
  document.body.innerHTML = html;
  const input = document.querySelector("input, textarea");
  return input ? besideField(input)?.textContent : undefined;
}

test("the row's only button, when it is its main one", () => {
  expect(pressed(`<div>${field()}${button("default")}</div>`)).toBe("Add");
  expect(pressed(`<div>${field()}${button("outline")}</div>`)).toBeUndefined();
  expect(pressed(`<div>${field()}${button("default", "disabled")}</div>`)).toBeUndefined();
});

test("nothing where it is not clear what is meant", () => {
  expect(pressed(`<div>${field()}${button("default")}${button("outline")}</div>`)).toBeUndefined();
  expect(pressed(`<div>${field()}${field()}${button("default")}</div>`)).toBeUndefined();
  expect(
    pressed(`<div>${field("<textarea></textarea>")}${button("default")}</div>`),
  ).toBeUndefined();
  // a dialog has its own Enter
  expect(
    pressed(`<div role="dialog"><div>${field()}${button("default")}</div></div>`),
  ).toBeUndefined();
});
