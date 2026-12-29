// @vitest-environment jsdom
// Files of the computer dropped where no view takes them: refused, or the browser would open them
// in the page's place (statewalker-platform#580). A field keeps its own way.

import { expect, it } from "vitest";
import { refuseStrayFiles } from "../../src/shell/dropped.js";

it("refuses files dropped outside the views that take them", () => {
  refuseStrayFiles();
  document.body.innerHTML = `<p>text</p><textarea></textarea><div><b>taken</b></div>`;
  const at = (selector: string) => document.querySelector(selector) as Element;
  at("div").addEventListener("dragover", (e) => e.preventDefault());
  const over = (selector: string, type: string, types: string[]) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    const dataTransfer = { types, dropEffect: "copy" };
    Object.assign(e, { dataTransfer });
    at(selector).dispatchEvent(e);
    return [e.defaultPrevented, dataTransfer.dropEffect];
  };
  expect(over("p", "dragover", ["Files"])).toEqual([true, "none"]);
  expect(over("p", "drop", ["Files"])).toEqual([true, "none"]);
  expect(over("p", "dragover", ["text/plain"])).toEqual([false, "copy"]);
  expect(over("textarea", "drop", ["Files"])).toEqual([false, "copy"]);
  expect(over("b", "dragover", ["Files"])).toEqual([true, "copy"]);
});
