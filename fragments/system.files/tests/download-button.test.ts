// @vitest-environment jsdom
// The Download button of a file nothing can show: it saves the file, a large one too, whose bytes
// the command leaves at its address (statewalker-platform#1082).

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { DOWNLOAD_BUTTON } from "../src/api.js";
import { activate } from "../src/client.js";

const URI = "resource://notes/a.bin";

test.each([
  ["a small file", { name: "a.bin", base64: btoa("small") }, "small"],
  ["a large file", { name: "a.bin", uri: URI }, "large"],
])("saves %s", async (_, answer, text) => {
  const drawn = new Map<string, (props: object, page: ClientContext) => { element: HTMLElement }>();
  activate({
    define: (name: string, draw: never) => void drawn.set(name, draw),
  } as unknown as ClientRenderer);
  const saved: Blob[] = [];
  URL.createObjectURL = (blob) => `blob:${saved.push(blob as Blob)}`;
  URL.revokeObjectURL = () => {};
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  const page = {
    run: async () => answer,
    content: { read: async () => new TextEncoder().encode("large") },
  } as unknown as ClientContext;
  const element = drawn.get(DOWNLOAD_BUTTON)?.({ text: "Download", uri: URI }, page).element;
  element?.querySelector("button")?.click();
  await vi.waitFor(() => expect(names).toEqual(["a.bin"]));
  expect(element?.querySelector("[role=alert]")?.textContent).toBe("");
  const bytes = await new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsText(saved[0] as Blob);
  });
  expect(bytes).toBe(text);
});
