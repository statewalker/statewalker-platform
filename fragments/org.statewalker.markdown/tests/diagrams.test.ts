// @vitest-environment jsdom
// The Mermaid diagrams of a text, drawn as pictures in the preview.

import type { ClientElement, ComponentRender, InstanceContext } from "@statewalker/core.sdk/client";
import { expect, test, vi } from "vitest";
import { MARKDOWN_NOTE } from "../src/api.js";
import { activate } from "../src/client.js";

const block = (text: string) => `\`\`\`mermaid\n${text}\n\`\`\`\n`;
const MAP = 'mindmap\n  root(("House"))\n    n0["roof"]';

test("a diagram is a picture for each theme, that loads nothing; what is typed beside it leaves it", async () => {
  const made = new Map<string, ComponentRender<never>>();
  activate({ define: (name: string, render: never) => made.set(name, render) } as never);
  const props = { uri: "resource://notes/a.md", title: "a", text: "" };
  const note = made.get(MARKDOWN_NOTE)?.(
    props as never,
    { content: { read: async () => undefined }, run: vi.fn() } as unknown as InstanceContext,
  ) as ClientElement;
  const update = (text: string) => note.update?.({ ...props, text } as never);
  const places = () => [...note.element.querySelectorAll<HTMLElement>("[data-diagram]")];
  const states = () => places().map((p) => p.dataset.diagram);

  update(`# A\n\n${block(MAP)}`);
  expect(places()[0]?.textContent).toContain("mindmap");
  await vi.waitFor(() => expect(states()).toEqual(["drawn"]), 10_000);
  const [first] = places();
  const pictures = [...(first?.querySelectorAll("img") ?? [])];
  expect(pictures).toHaveLength(2);
  expect(decodeURIComponent(pictures[0]?.src ?? "")).toMatch(/^data:image\/svg\+xml.*roof/s);
  expect(pictures[0]?.alt).toContain("House");
  expect(pictures[0]?.width).toBeGreaterThan(0);

  update(`# A\n\n${block(MAP)}\nMore.\n\n${block("flowchart LR\n  A -->")}`);
  await vi.waitFor(() => expect(states()).toEqual(["drawn", "failed"]));
  expect(places()[0]).toBe(first);
  // one that can't be drawn keeps its code, and says why
  expect(places()[1]?.querySelector("code")?.textContent).toContain("A -->");
  expect(places()[1]?.querySelector("p")?.textContent).toMatch(/line 2/);
  // code of another language is no diagram
  update("```js\nmindmap\n```\n");
  expect(places()).toEqual([]);
});
