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
  at("add").blur(); // as a browser does with what is disabled
  (at("add") as HTMLButtonElement).disabled = true;
  await has("text");
});

test("a view that closes gives them back to where they were", async () => {
  at("o").focus();
  at("a1").focus();
  press();
  document.querySelector('[data-panel-id="todos"]')?.remove();
  await has("o");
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
