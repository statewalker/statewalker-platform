// @vitest-environment jsdom
// The client half: the collections, listed and made; one collection's documents with what the
// search has of each, asked with commands as the page's member; its paths changed in a form.

import { AddPage } from "@statewalker/fragment.web-pages/api";
import { FileActionsFor } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CollectionPanel, CollectionsPanel, start } from "../client/client.js";
import {
  ChangeCollection,
  ListCollections,
  ListDocuments,
  MakeCollection,
  OwnFolder,
  RemoveCollection,
} from "../src/api.js";

const opened = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/core.shell.browser", async (original) => ({
  ...(await original<typeof import("@statewalker/core.shell.browser")>()),
  openFile: opened,
}));

const sent = vi.hoisted(() => vi.fn());
vi.mock("@statewalker/system.explorer/drop-files", () => ({ sendFiles: sent }));

// each label is its key
const labels = Object.fromEntries(
  "title files ask hint save cancel new none loading edit again empty partial addFiles drop sending read reading waiting unread off kind scanned size protected unreadable failed nothing instead delete"
    .split(" ")
    .map((key) => [key, key]),
);
Object.assign(labels, { documents: "{count} documents" });

let n = 0;
/** The props of a view holding `model`, and the commands its page runs, answered by `answers`. */
function page(model: object, answers: Record<string, unknown>) {
  const surfaceId = `view-${++n}`;
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === surfaceId ? { labels, ...model } : undefined) as never);
  const run = vi.fn(async (id: string, _args?: object) => {
    const answer = answers[id];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  start({ run } as never);
  return { run, props: { client, surfaceId, props: {}, node: {} } as unknown as ComponentProps };
}
afterEach(() => {
  cleanup();
  opened.mockClear();
});

const uri = "resource://notes/collections/x.collection.json";
const collection = { uri, title: "Papers", files: ["notes/papers", "!notes/old"] };

it("lists the collections; one is made from its title and its lines, and opened", async () => {
  const { props, run } = page(
    {},
    {
      [ListCollections.id]: { collections: [collection] },
      [MakeCollection.id]: { ...collection, uri: `${uri}2` },
    },
  );
  render(<CollectionsPanel {...props} />);
  fireEvent.click(await screen.findByText("Papers"));
  expect(opened).toHaveBeenCalledWith(uri, { newTab: false });
  fireEvent.click(screen.getByLabelText("delete: Papers"));
  await waitFor(() => expect(run).toHaveBeenCalledWith(RemoveCollection.id, { collection: uri }));
  fireEvent.click(screen.getByText("new"));
  const save = screen.getByText("save") as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("title"), { target: { value: "New" } });
  // a title is enough: its documents may come later
  expect(save.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("files"), {
    target: { value: " notes/a \n\n!notes/b\n" },
  });
  fireEvent.click(save);
  await waitFor(() => expect(opened).toHaveBeenCalledWith(`${uri}2`));
  expect(run).toHaveBeenCalledWith(MakeCollection.id, {
    title: "New",
    files: ["notes/a", "!notes/b"],
  });
});

it("a member who only reads is offered no new one; a refusal is said in the form", async () => {
  const reading = page({ reader: true }, { [ListCollections.id]: { collections: [] } });
  render(<CollectionsPanel {...reading.props} />);
  await screen.findByText("none");
  expect(screen.queryByText("new")).toBeNull();
  cleanup();
  const refused = page(
    {},
    {
      [ListCollections.id]: { collections: [] },
      [MakeCollection.id]: new Error("Not a path"),
    },
  );
  render(<CollectionsPanel {...refused.props} />);
  fireEvent.click(screen.getByText("new"));
  fireEvent.change(screen.getByLabelText("title"), { target: { value: "New" } });
  fireEvent.change(screen.getByLabelText("files"), { target: { value: "*" } });
  fireEvent.click(screen.getByText("save"));
  expect((await screen.findByRole("alert")).textContent).toBe("Not a path");
  // what was typed stays
  expect((screen.getByLabelText("files") as HTMLTextAreaElement).value).toBe("*");
});

it("shows what the search has of each document, and changes what is taken", async () => {
  const { props, run } = page(
    { uri, rev: 1 },
    {
      [ListDocuments.id]: {
        collection,
        documents: [
          { uri: "resource://notes/a.md", path: "notes/a.md", size: 1, state: "read" },
          { uri: "resource://notes/b", path: "notes/b", size: 1, state: "unread", reason: "size" },
          { uri: "resource://notes/c", path: "notes/c", size: 1, state: "waiting" },
          { uri: "resource://notes/d", path: "notes/d", size: 1 },
        ],
        partial: true,
      },
      [ChangeCollection.id]: collection,
    },
  );
  render(<CollectionPanel {...props} />);
  await screen.findByText(/4 documents\s*partial/);
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows).toEqual(["notes/a.md", "notes/bsize", "notes/cwaiting", "notes/d"]);
  fireEvent.click(screen.getByText("notes/a.md"));
  expect(opened).toHaveBeenCalledWith("resource://notes/a.md", { newTab: false });
  fireEvent.click(screen.getByText("edit"));
  fireEvent.change(screen.getByLabelText("files"), {
    target: { value: "notes/papers\nnotes/more" },
  });
  fireEvent.click(screen.getByText("save"));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith(ChangeCollection.id, {
      collection: uri,
      title: "Papers",
      add: ["notes/more"],
      remove: ["!notes/old"],
    }),
  );
  await waitFor(() => expect(screen.queryByText("save")).toBeNull());
});

it("files dropped or chosen, and a web page, go to the collection's own folder", async () => {
  const folder = "resource://notes/collections/x";
  const { props, run } = page(
    { uri, rev: 1 },
    {
      [ListDocuments.id]: { collection, documents: [], partial: false },
      [OwnFolder.id]: { folder },
      [FileActionsFor.id]: {
        actions: [
          { title: "Page…", icon: "globe", command: AddPage.id },
          { title: "Other", command: "x/other" },
        ],
      },
    },
  );
  const { container } = render(<CollectionPanel {...props} />);
  await screen.findByText("Page…");
  expect(screen.queryByText("Other")).toBeNull();
  const file = new File(["a"], "a.txt");
  const dataTransfer = {
    types: ["Files"],
    getData: () => "",
    items: [{ kind: "file", getAsFile: () => file }],
  };
  fireEvent.drop(screen.getByText("empty"), { dataTransfer });
  const files = { files: [{ path: "a.txt", file }], folders: [] };
  await waitFor(() => expect(sent).toHaveBeenLastCalledWith(files, folder, expect.anything()));
  await waitFor(() =>
    expect((screen.getByText("addFiles") as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.change(container.querySelector("input[type=file]") as Element, {
    target: { files: [file] },
  });
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect((screen.getByText("Page…") as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByText("Page…"));
  await waitFor(() => expect(run).toHaveBeenCalledWith(AddPage.id, { folder }));
});

it("tells what the documents are about, where there are summaries", async () => {
  const documents = ["a", "b"].map((name) => ({ uri: `resource://notes/${name}.md`, path: name }));
  const { props, run } = page(
    { uri, rev: 1, asks: true },
    {
      "org.statewalker.chat/new": { id: "s1" },
      [ListDocuments.id]: { collection, documents, partial: false },
      "org.statewalker.summaries/overview": {
        state: "ready",
        summary: "Papers on roofs",
        questions: ["Which is red?"],
        entries: [{ uri: documents[1]?.uri, summary: "A red roof" }],
      },
    },
  );
  render(<CollectionPanel {...props} />);
  expect(await screen.findByText("Papers on roofs")).toBeTruthy();
  expect(screen.getByText("A red roof").closest("button")?.textContent).toContain("b");
  // a chat on them, one with a question written for its person to send
  fireEvent.click(screen.getByText("ask"));
  expect(run).toHaveBeenCalledWith("org.statewalker.chat/new", { collection: uri });
  fireEvent.click(screen.getByText("Which is red?"));
  expect(run).toHaveBeenCalledWith("org.statewalker.chat/new", {
    collection: uri,
    draft: "Which is red?",
  });
});
