// @vitest-environment jsdom
// The e-book reader in a page: a chapter at a time, the one a citation names, the one it was left
// at; what a book holds is never markup of the page's.

import type {
  ClientElement,
  ComponentRender,
  DocumentPlace,
  FoundText,
  InstanceContext,
} from "@statewalker/core.sdk/client";
import { ReadDocument } from "@statewalker/system.files/api";
import { expect, test, vi } from "vitest";
import { EBOOK_READER, type Ebook, type EbookReaderProps } from "../src/api.js";
import { activate } from "../src/client.js";

const uri = "resource://notes/book.epub";
const sections = ["one", "two", "three"].map((key) => ({ key, title: key, level: 1 }));
const labels = { previous: "Previous", next: "Next", chapter: "Chapter", failed: "Unread" };

function open(given: Partial<Ebook> = {}, left?: string) {
  let render: ComponentRender<EbookReaderProps> | undefined;
  activate({
    define: (name: string, made: never) => {
      if (name === EBOOK_READER) render = made;
    },
  } as never);
  const run = vi.fn(async (_: string, { section }: { section: string }) => ({
    markdown: `# ${section}\n\n<img src=x onerror=alert(1)>`,
  }));
  let go: ((place: DocumentPlace) => void) | undefined;
  let kept: (() => unknown) | undefined;
  const context = {
    run,
    places: (g: typeof go) => (go = g),
    state: {
      get: () => left,
      changed: vi.fn(),
      keep: (_: string, read: () => unknown) => {
        kept = read;
        return () => undefined;
      },
    },
  } as unknown as InstanceContext;
  Element.prototype.scrollIntoView = vi.fn();
  const made = render?.(
    { uri, book: JSON.stringify({ sections, labels, ...given }) },
    context,
  ) as ClientElement;
  const button = (name: string) =>
    [...made.element.querySelectorAll("button")].find((b) => b.textContent === name) as HTMLElement;
  const heading = () => made.element.querySelector("h1")?.textContent;
  return {
    made,
    run,
    button,
    heading,
    go: (section: string, found?: FoundText) => go?.({ section, found }),
    kept: () => kept?.(),
  };
}

test("chapters are read one at a time, and what is in them stays text", async () => {
  const { made, run, button, heading, kept } = open();
  await vi.waitFor(() => expect(heading()).toBe("one"));
  expect(run).toHaveBeenLastCalledWith(ReadDocument.id, { uri, section: "one" });
  expect(made.element.querySelector("img")).toBeNull();
  expect((button("Previous") as HTMLButtonElement).disabled).toBe(true);
  button("Next").click();
  await vi.waitFor(() => expect(heading()).toBe("two"));
  expect(kept()).toBe("two");
  const list = made.element.querySelector("select") as HTMLSelectElement;
  expect(list.selectedIndex).toBe(1);
  list.selectedIndex = 2;
  list.dispatchEvent(new Event("change"));
  await vi.waitFor(() => expect(heading()).toBe("three"));
  expect((button("Next") as HTMLButtonElement).disabled).toBe(true);
});

test("it opens where it was left, and goes to a cited chapter", async () => {
  const { heading, go } = open({}, "three");
  await vi.waitFor(() => expect(heading()).toBe("three"));
  go("nowhere");
  go("two");
  await vi.waitFor(() => expect(heading()).toBe("two"));
});

test("what was found in a chapter is marked there, until another one is read", async () => {
  const marks = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { highlights: marks });
  vi.stubGlobal("Highlight", Set);
  const marked = () => [...marks.values()].flatMap((ranges) => [...ranges].map(String));
  const { made, heading, go, button } = open();
  document.body.append(made.element);
  await vi.waitFor(() => expect(heading()).toBe("one"));
  go("two", { pattern: "two|three" });
  await vi.waitFor(() => expect(marked()).toEqual(["two"]));
  button("Next").click();
  await vi.waitFor(() => expect(heading()).toBe("three"));
  await new Promise((done) => setTimeout(done, 60));
  expect(marked()).toEqual([]);
  vi.unstubAllGlobals();
});

test("it says why there is nothing to read", async () => {
  const { made, run } = open({ sections: [], problem: "Protected" });
  expect(made.element.querySelector("[role=status]")?.textContent).toBe("Protected");
  expect(run).not.toHaveBeenCalled();
  run.mockRejectedValueOnce(new Error("gone"));
  made.update?.({ book: JSON.stringify({ sections, labels }) });
  await vi.waitFor(() =>
    expect(made.element.querySelector("[role=status]")?.textContent).toBe("Unread"),
  );
});
