// @vitest-environment jsdom
// The panel of the indexes: each project's index, its kinds and how far each is, the files it takes,
// and the commands its switches, its form and its button run as the page's member.

import { Projects } from "@statewalker/system.files/api";
import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { start } from "../client/client.js";
import { IndexesPanel } from "../client/indexes.js";
import {
  CreateIndex,
  type IndexStatus,
  indexesView,
  Reindex,
  RemoveIndex,
  Status,
  Unread,
  UpdateIndex,
} from "../src/api.js";

let VIEW = indexesView("alice");
const NOTES = "resource://w/notes";
const SITE = "resource://w/site";
// each label is its key, with what it is filled with
const labels = Object.fromEntries(
  "hint none on off waiting working words always meaning parts noModel all choose extensions exclude save refresh notProject partial kind"
    .split(" ")
    .map((key) => [key, key]),
);
Object.assign(labels, {
  files: "{count} files, {blocks} sections",
  checked: "checked {when}",
  progress: "{count} of {total}",
  only: "only {list}",
  without: "without {list}",
  unread: "{count} left out",
});

let member = 0;
afterEach(() => {
  // what a view keeps is its member's: the next test is of another
  VIEW = indexesView(`alice${++member}`);
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const index = (more: Partial<IndexStatus> = {}): IndexStatus => ({
  project: NOTES,
  on: true,
  kinds: ["words", "meaning"],
  documents: 3,
  blocks: 9,
  indexed: 1,
  meaning: 3,
  working: false,
  ...more,
});

/** The panel over `status`, which a test may change; `ran`: the commands it ran, reads left out. */
function panel(
  status: { indexes: IndexStatus[] },
  {
    reader = false,
    fails = "",
    answer = async () => {},
  }: {
    reader?: boolean;
    fails?: string;
    /** Runs before a command is answered, reads too. */
    answer?: (id: string, args: { project?: string }) => Promise<void>;
  } = {},
) {
  const ran: [string, object][] = [];
  start({
    run: async (id: string, args: object) => {
      if (id === Status.id) {
        await answer(id, args);
        return status;
      }
      if (id === Unread.id)
        return {
          indexes: [{ project: NOTES, files: [{ path: "a.png", reason: "kind" }], total: 1 }],
        };
      if (id === Projects.id)
        return {
          projects: [
            { uri: NOTES, name: "Notes" },
            { uri: SITE, name: "Site" },
            { uri: "resource://w/app %231", name: "App" },
          ],
        };
      ran.push([id, args]);
      await answer(id, args);
      if (fails) throw new Error(fails);
      return {};
    },
  } as never);
  const client = new ClientStub("test");
  vi.spyOn(client, "model").mockReturnValue({ labels, reader } as never);
  const props = { client, surfaceId: VIEW, props: {}, node: {} } as unknown as ComponentProps;
  render(<IndexesPanel {...props} />);
  return ran;
}
const toggle = (name: string) => screen.findByRole("switch", { name });

it("shows each index: its project's name, its files, its kinds and how far each is", async () => {
  panel({
    indexes: [
      index({ meaning: 2, extensions: ["md"], exclude: ["old"], working: true }),
      index({ project: "resource://w", kinds: ["words"], meaning: undefined }),
    ],
  });
  const [notes, mount] = (await screen.findAllByRole("heading", { level: 3 })).map((h) =>
    within(h.closest("li") as HTMLElement),
  );
  expect(notes?.getByText("Notes")).toBeTruthy();
  expect(notes?.getByText(/^3 files, 9 sections · checked/).textContent).toContain("working");
  expect(notes?.getByText("2 of 3")).toBeTruthy();
  expect(notes?.getByText("only md; without old")).toBeTruthy();
  fireEvent.click(notes?.getByRole("button", { name: "1 left out" }) as HTMLElement);
  expect(notes?.getByText("a.png").parentElement?.textContent).toContain("kind");
  // files outside the projects: no manifest to keep a choice in
  expect(mount?.getByText("notProject")).toBeTruthy();
  for (const s of mount?.getAllByRole("switch") ?? [])
    expect((s as HTMLButtonElement).disabled).toBe(true);
});

it("turns an index and its kinds on and off, and brings it up to date", async () => {
  const status = { indexes: [index()] };
  const ran = panel(status);
  fireEvent.click(await toggle("parts Notes"));
  await waitFor(() =>
    expect(ran.at(-1)).toEqual([
      UpdateIndex.id,
      { project: NOTES, kinds: ["words", "meaning", "parts"] },
    ]),
  );
  await waitFor(async () =>
    expect(((await toggle("meaning Notes")) as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(await toggle("meaning Notes"));
  await waitFor(() =>
    expect(ran.at(-1)).toEqual([RemoveIndex.id, { project: NOTES, kinds: ["meaning"] }]),
  );
  const refresh = () => screen.getByRole("button", { name: "refresh Notes" }) as HTMLButtonElement;
  await waitFor(() => expect(refresh().disabled).toBe(false));
  fireEvent.click(refresh());
  await waitFor(() => expect(ran.at(-1)).toEqual([Reindex.id, { under: NOTES, wait: false }]));
  await waitFor(() => expect(refresh().disabled).toBe(false));

  status.indexes = [index({ on: false, kinds: [], documents: 0, blocks: 0, meaning: undefined })];
  fireEvent.click(await toggle("on Notes"));
  await waitFor(() => expect(ran.at(-1)).toEqual([RemoveIndex.id, { project: NOTES }]));
  expect(await screen.findByText("off")).toBeTruthy();
  expect(screen.queryByRole("switch", { name: "parts Notes" })).toBeNull();
  await waitFor(async () =>
    expect(((await toggle("on Notes")) as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(await toggle("on Notes"));
  await waitFor(() => expect(ran.at(-1)).toEqual([CreateIndex.id, { project: NOTES }]));
});

it("keeps what is typed when the panel is drawn again, until it is saved", async () => {
  panel({ indexes: [index({ extensions: ["md"] })] });
  fireEvent.click(await screen.findByRole("button", { name: "choose Notes" }));
  fireEvent.change(screen.getByLabelText("extensions"), { target: { value: "md, txt" } });
  cleanup();
  const ran = panel({ indexes: [index({ extensions: ["md"] })] });
  const field = (await screen.findByLabelText("extensions")) as HTMLInputElement;
  expect(field.value).toBe("md, txt");
  fireEvent.submit(field.closest("form") as HTMLFormElement);
  await waitFor(() =>
    expect(ran.at(-1)).toEqual([UpdateIndex.id, { project: NOTES, extensions: ["md", "txt"] }]),
  );
  await waitFor(() => expect(screen.queryByLabelText("extensions")).toBeNull());
});

it("chooses the files an index takes, starting from those it takes now", async () => {
  const ran = panel({ indexes: [index({ extensions: ["md"] })] });
  fireEvent.click(await screen.findByRole("button", { name: "choose Notes" }));
  const extensions = screen.getByLabelText("extensions") as HTMLInputElement;
  expect(extensions.value).toBe("md");
  fireEvent.change(extensions, { target: { value: "md, pdf," } });
  fireEvent.change(screen.getByLabelText("exclude"), { target: { value: "old; a b/c" } });
  fireEvent.click(screen.getByRole("button", { name: "save" }));
  await waitFor(() => expect(screen.queryByLabelText("extensions")).toBeNull());
  expect(ran).toEqual([
    [UpdateIndex.id, { project: NOTES, extensions: ["md", "pdf"], exclude: ["old", "a b/c"] }],
  ]);
});

it("says at its project why a choice was refused, and keeps the form open", async () => {
  panel({ indexes: [index()] }, { fails: "The manifest is damaged" });
  fireEvent.click(await screen.findByRole("button", { name: "choose Notes" }));
  fireEvent.change(screen.getByLabelText("exclude"), { target: { value: "old" } });
  fireEvent.click(screen.getByRole("button", { name: "save" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The manifest is damaged");
  expect(screen.getByLabelText("extensions")).toBeTruthy();
});

it("lets a member who only reads choose nothing", async () => {
  panel({ indexes: [index()] }, { reader: true });
  for (const s of await screen.findAllByRole("switch"))
    expect((s as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "choose Notes" })).toBeNull();
});

it("follows an index while it is made, and stops when it is whole", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const status = { indexes: [index({ meaning: 1 })] };
  panel(status);
  expect(await screen.findByText("1 of 3")).toBeTruthy();
  // a file that failed is not waited for
  status.indexes = [index({ meaning: 2, failed: 1 })];
  await vi.advanceTimersByTimeAsync(2100);
  expect(await screen.findByText("2 of 3")).toBeTruthy();
  status.indexes = [index({ meaning: 3 })];
  await vi.advanceTimersByTimeAsync(5000);
  expect(screen.queryByText("3 of 3")).toBeNull();
});

it("locks each project while its own command runs", async () => {
  const ends = new Map<string, () => void>();
  panel(
    { indexes: [index(), index({ project: SITE })] },
    {
      answer: (id, { project }) =>
        id === Status.id || !project ? Promise.resolve() : new Promise((r) => ends.set(project, r)),
    },
  );
  const locked = async (name: string) =>
    ((await toggle(`meaning ${name}`)) as HTMLButtonElement).disabled;
  fireEvent.click(await toggle("meaning Notes"));
  fireEvent.click(await toggle("meaning Site"));
  await waitFor(() => expect(ends.size).toBe(2));
  expect([await locked("Notes"), await locked("Site")]).toEqual([true, true]);
  ends.get(NOTES)?.();
  await waitFor(async () => expect(await locked("Notes")).toBe(false));
  expect(await locked("Site")).toBe(true);
  ends.get(SITE)?.();
  await waitFor(async () => expect(await locked("Site")).toBe(false));
});

it("changes only what was asked of it, when someone else chose since", async () => {
  const status = { indexes: [index()] };
  const ran = panel(status);
  fireEvent.click(await screen.findByRole("button", { name: "choose Notes" }));
  status.indexes = [index({ kinds: ["words"], exclude: ["private"] })];
  fireEvent.click(await toggle("parts Notes"));
  await waitFor(() =>
    expect(ran).toEqual([[UpdateIndex.id, { project: NOTES, kinds: ["words", "parts"] }]]),
  );
  await waitFor(async () =>
    expect(((await toggle("parts Notes")) as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.change(screen.getByLabelText("extensions"), { target: { value: "md" } });
  fireEvent.click(screen.getByRole("button", { name: "save" }));
  await waitFor(() =>
    expect(ran.at(-1)).toEqual([UpdateIndex.id, { project: NOTES, extensions: ["md"] }]),
  );
  await waitFor(() => expect(screen.queryByLabelText("extensions")).toBeNull());
});

it("asks again after no answer, from the first time on", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let away = true;
  const status = { indexes: [index({ meaning: 1 })] };
  panel(status, {
    answer: async () => {
      if (away) throw new Error("connection lost");
    },
  });
  expect((await screen.findByRole("alert")).textContent).toBe("connection lost");
  away = false;
  await vi.advanceTimersByTimeAsync(5100);
  expect(await screen.findByText("1 of 3")).toBeTruthy();
  away = true;
  await vi.advanceTimersByTimeAsync(2100);
  expect((await screen.findByRole("alert")).textContent).toBe("connection lost");
  away = false;
  status.indexes = [index({ meaning: 2 })];
  await vi.advanceTimersByTimeAsync(5100);
  expect(await screen.findByText("2 of 3")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("knows a project whose folder's name an address reads otherwise, and names it by its address", async () => {
  const project = "resource://w/app #1";
  const ran = panel({ indexes: [index({ project })] });
  fireEvent.click(await screen.findByRole("button", { name: "refresh App" }));
  await waitFor(() =>
    expect(ran.at(-1)).toEqual([Reindex.id, { under: "resource://w/app %231", wait: false }]),
  );
  expect(((await toggle("meaning App")) as HTMLButtonElement).disabled).toBe(false);
});
