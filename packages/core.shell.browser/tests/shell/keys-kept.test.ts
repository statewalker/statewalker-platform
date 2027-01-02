// The keys of a person who works with the keyboard go on when what had them goes (#1161).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { keepKeys } from "../../src/shell/keys-kept.js";

let stop: () => void;
beforeEach(() => {
  document.body.innerHTML = `
    <div data-panel data-panel-id="todos">
      <textarea id="text"></textarea><button id="add">Add</button>
      <ul><li id="a"><button id="a1">Done</button></li><li id="b"><button id="b1">Done</button></li></ul>
    </div>
    <div data-panel data-panel-id="other"><button id="o">Other</button></div>`;
  stop = keepKeys();
});
afterEach(() => stop());

const at = (id: string) => document.getElementById(id) as HTMLElement;
const press = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
const has = (id: string) => vi.waitFor(() => expect(document.activeElement?.id).toBe(id));

test("a button that goes with its item gives them to the one at its place", async () => {
  at("a1").focus();
  press();
  at("a").remove();
  await has("b1");
});

test("a button that can't be pressed any more gives them to its field", async () => {
  at("add").focus();
  press();
  (at("add") as HTMLButtonElement).disabled = true;
  await new Promise((done) => setTimeout(done, 20));
  at("add").blur(); // as a browser does, when it draws next
  await has("text");
});

test("a button drawn anew that can't be pressed gives them to its field too", async () => {
  at("add").focus();
  press();
  const anew = at("add").cloneNode(true) as HTMLButtonElement;
  anew.disabled = true;
  at("add").replaceWith(anew);
  await has("text");
});

test("the field may be an editor's text, whose tabIndex is -1 in a browser", async () => {
  const editor = document.createElement("div");
  editor.id = "editor";
  editor.setAttribute("contenteditable", "true");
  Object.defineProperty(editor, "tabIndex", { value: -1 });
  editor.focus = () => editor.setAttribute("data-focused", "");
  at("text").replaceWith(editor);
  at("add").focus();
  press();
  (at("add") as HTMLButtonElement).disabled = true;
  await new Promise((done) => setTimeout(done, 20));
  at("add").blur();
  await vi.waitFor(() => expect(editor.hasAttribute("data-focused")).toBe(true));
});

test("a button that moves with its item keeps them, one left by Escape does not get them back", async () => {
  at("a1").focus();
  press();
  document.querySelector("ul")?.append(at("a"));
  await has("a1");
  at("a1").blur();
  at("b").remove();
  await new Promise((done) => setTimeout(done, 300));
  expect(document.activeElement).toBe(document.body);
});

test("a view that closes gives them back to where they were", async () => {
  at("o").focus();
  at("a1").focus();
  press();
  document.querySelector('[data-panel-id="todos"]')?.remove();
  await has("o");
});

test("a file that closes gives them to the one that comes to the front, not to the files' list", async () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="dv-active-group"><div data-panel="editor:b" data-panel-id="b"><textarea id="b2"></textarea></div></div>`,
  );
  at("o").focus(); // the list it was opened from
  at("b2").focus();
  press();
  const group = document.querySelector(".dv-active-group") as HTMLElement;
  group.innerHTML = `<div data-panel="editor:a" data-panel-id="a-tab"><textarea id="a2"></textarea></div>`;
  await has("a2");
});

test("whoever took them, or works with the mouse, is left alone", async () => {
  at("a1").focus();
  press();
  at("a").remove();
  at("o").focus();
  await new Promise((done) => setTimeout(done, 300));
  expect(document.activeElement?.id).toBe("o");
  at("b1").focus();
  document.dispatchEvent(new Event("pointerdown"));
  at("b").remove();
  await new Promise((done) => setTimeout(done, 300));
  expect(document.activeElement).toBe(document.body);
});
