// The kernel's ./a2ui and ./client entries, formerly the package core.a2ui
// (statewalker/statewalker-root#851): what a fragment's views and its client half import from them.

import { expect, test } from "vitest";
import * as a2ui from "../src/a2ui.js";
import * as client from "../src/client-half.js";

test("./a2ui: the messages, the shared editor view, and nothing of the client half", () => {
  for (const name of [
    "text",
    "row",
    "column",
    "divider",
    "list",
    "field",
    "button",
    "image",
    "act",
    "bind",
  ])
    expect(typeof (a2ui as Record<string, unknown>)[name], name).toBe("function");
  expect(a2ui.Editor).toBeDefined();
  expect(typeof a2ui.editorRef).toBe("function");
  expect("draftText" in a2ui).toBe(false);
});

test("./client: the client half's contract, with draftText", () => {
  expect(typeof client.draftText).toBe("function");
  expect("text" in client).toBe(false);
});

test("a message is A2UI: text gives a Text component", () => {
  expect(JSON.stringify(a2ui.text("greeting", "hello"))).toContain("hello");
});
