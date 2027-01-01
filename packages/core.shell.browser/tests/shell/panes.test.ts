// @vitest-environment jsdom
// The view a command shows takes the keys once it is drawn, also when the dialog that asked for it
// gives them back to where it was opened from meanwhile.

import { beforeEach, expect, test, vi } from "vitest";
import { focusIn } from "../../src/shell/panes.js";

beforeEach(() => {
  document.body.innerHTML =
    '<button id="from"></button><div role="dialog"><input id="asks"></div>' +
    '<div id="dock"><div data-panel data-panel-id="page"></div></div>';
  (document.activeElement as HTMLElement | null)?.blur?.();
});
const at = (id: string) => document.getElementById(id) as HTMLElement;
const draw = () => {
  at("dock").firstElementChild?.insertAdjacentHTML("beforeend", '<textarea id="text"></textarea>');
};
/** Asks for the page's view before it is there, `id` takes the keys meanwhile, and it is drawn. */
async function asked(id: string, before = () => {}) {
  const panel = at("dock").firstElementChild as HTMLElement;
  panel.removeAttribute("data-panel");
  focusIn(at("dock"), "page", 1000);
  before();
  at(id).focus();
  await new Promise((r) => setTimeout(r, 120));
  panel.setAttribute("data-panel", "");
  draw();
}

test("the view takes the keys a closed dialog gave back meanwhile", async () => {
  await asked("from");
  await vi.waitFor(() => expect(document.activeElement?.id).toBe("text"));
});

test("whoever went elsewhere, or is asked something, keeps the keys", async () => {
  await asked("from", () => document.dispatchEvent(new Event("pointerdown")));
  await new Promise((r) => setTimeout(r, 200));
  expect(document.activeElement?.id).toBe("from");
  at("from").blur();
  await asked("asks");
  await new Promise((r) => setTimeout(r, 200));
  expect(document.activeElement?.id).toBe("asks");
});
