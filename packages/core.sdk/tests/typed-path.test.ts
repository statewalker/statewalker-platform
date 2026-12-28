// The paths people type and see, and the URIs commands take.

import { expect, test } from "vitest";
import { shownPath, typedUri } from "../src/index.js";

test("a typed path is a URI of the tree; a URI stays one", () => {
  expect(typedUri(" /notes/docs/ ")).toBe("resource://notes/docs");
  expect(typedUri("notes")).toBe("resource://notes");
  expect(typedUri("/notes/50% off?")).toBe("resource://notes/50%25 off%3F");
  expect(typedUri("resource://notes/a")).toBe("resource://notes/a");
  expect(typedUri("  ")).toBe("");
});

test("a URI is shown as its path, as it was typed", () => {
  for (const path of ["/notes/docs", "/notes/50% off?"])
    expect(shownPath(typedUri(path))).toBe(path);
  expect(shownPath("https://a.example/")).toBe("https://a.example/");
  expect(shownPath("resource://notes/100%")).toBe("/notes/100%");
});
