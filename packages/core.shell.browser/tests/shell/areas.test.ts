// @vitest-environment jsdom
// F6 goes from area to area of the page (src/shell/areas.ts; statewalker-platform#1164).

import { afterEach, expect, test } from "vitest";
import { goToArea } from "../../src/shell/areas.js";

afterEach(() => document.body.replaceChildren());

test("F6 goes through the areas as they stand, back to what had the keys there", () => {
  const group = (id: string, inside: string) =>
    `<div class="dv-groupview" id="${id}"><nav><button>tab</button></nav>` +
    `<div data-panel data-panel-id="${id}">${inside}</div></div>`;
  document.body.innerHTML = `<div class="sw-page"><header><button id="file">File</button></header>
    ${group("middle", "<button id='add'>Add</button><textarea id='text'></textarea>")}
    ${group("files", '<div role="tree" tabindex="0" id="tree"></div>')}
    <nav id="rail"><button id="icon">Files</button></nav>
    <nav id="empty"></nav>
    <footer><button id="line">Line</button></footer></div>`;
  const left = { rail: 0, files: 40, middle: 300 };
  for (const [id, x] of Object.entries(left))
    (document.getElementById(id) as HTMLElement).getBoundingClientRect = () => new DOMRect(x, 30);
  const go = (by: 1 | -1) => {
    goToArea(by);
    return document.activeElement?.id;
  };
  expect([go(1), go(1), go(1), go(1), go(1), go(1)]).toEqual([
    "file",
    "icon",
    "tree",
    "text",
    "line",
    "file",
  ]);
  expect(go(-1)).toBe("line");
  document.getElementById("add")?.focus();
  expect(go(1)).toBe("line");
  expect(go(-1)).toBe("add");
});
