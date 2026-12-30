// @vitest-environment jsdom
// What a chat rests on, over its composer: every document, or a collection without the documents
// unchecked, each choice made with the chat's command.

import type { Collection } from "@statewalker/fragment.collections/api";
import { ListCollections, ListDocuments } from "@statewalker/fragment.collections/api";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Rests } from "../client/rests.js";
import { type Rests as OnThese, RestOn } from "../src/api.js";

const labels = {
  documents: "Documents",
  allDocuments: "All documents",
  leftOut: "left out: {count}",
  noCollections: "No collections yet",
  noDocuments: "None",
  notRead: "not read",
};
const papers: Collection = { uri: "resource://n/p", title: "Papers", files: ["n/p"] };

function shown(rests: OnThese | null, collections = [papers], refuse = "") {
  const run = vi.fn(async (id: string, _args?: object) => {
    if (id === ListCollections.id) return { collections };
    if (id === RestOn.id && refuse) throw new Error(refuse);
    if (id === ListDocuments.id)
      return {
        documents: [
          { uri: "resource://n/p/a", path: "n/p/a", size: 1, state: "read" },
          { uri: "resource://n/p/b", path: "n/p/b", size: 1, state: "unread", reason: "scanned" },
        ],
      };
    return {};
  });
  render(<Rests session="s1" rests={rests} labels={labels} run={run as never} />);
  return run;
}
const open = () => fireEvent.click(screen.getByRole("button"));
afterEach(cleanup);

it("rests on every document at first; nothing is asked until it is opened", async () => {
  const run = shown(null);
  expect(screen.getByRole("button").textContent).toContain("All documents");
  expect(run).not.toHaveBeenCalled();
  open();
  fireEvent.click(await screen.findByLabelText("Papers"));
  expect(run).toHaveBeenLastCalledWith(RestOn.id, { id: "s1", collection: papers.uri });
});

it("lists the collection's documents, each unchecked and checked again", async () => {
  const without = ["n/p/b"];
  const run = shown({ collection: papers.uri, title: "Papers", without });
  expect(screen.getByRole("button").textContent).toContain("Papers(left out: 1)");
  open();
  const [a, b] = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
  expect([a?.checked, b?.checked]).toEqual([true, false]);
  expect(screen.getByText("not read")).toBeTruthy();
  fireEvent.click(a as HTMLElement);
  const on = { id: "s1", collection: papers.uri };
  expect(run).toHaveBeenLastCalledWith(RestOn.id, { ...on, without: ["n/p/b", "n/p/a"] });
  await waitFor(() => expect(b?.disabled).toBe(false));
  fireEvent.click(b as HTMLElement);
  expect(run).toHaveBeenLastCalledWith(RestOn.id, { ...on, without: [] });
  await waitFor(() => expect(b?.disabled).toBe(false));
  fireEvent.click(screen.getByLabelText("All documents"));
  expect(run).toHaveBeenLastCalledWith(RestOn.id, { id: "s1" });
});

it("says why a choice is refused; a collection that is gone stays named", async () => {
  shown({ collection: "resource://n/gone", title: "Gone", without: [] }, [papers], "refused");
  open();
  expect(((await screen.findByLabelText("Gone")) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByLabelText("Papers"));
  expect((await screen.findByRole("alert")).textContent).toBe("refused");
});
