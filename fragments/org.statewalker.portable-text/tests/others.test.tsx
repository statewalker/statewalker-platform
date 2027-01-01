// @vitest-environment jsdom
// Two people in one note (client/take.ts): what somebody else writes comes into the text beside
// what is done here, and Undo takes back one's own words alone.

import { screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { later, opened } from "./opened.js";

const NOTE =
  "---\ntags: [cabin]\n---\n\n# Diary\n\nThe *roofer* came, see [the offer](offer.md).\n\n- [ ] ladder\n- [ ] nails\n\nThe nights are cold.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe end.\n";
type Note = Awaited<ReturnType<typeof opened>>;

/** Puts the cursor in the paragraph that holds `words`, `offset` letters in (its end otherwise). */
async function cursorIn(note: Note, words: string, offset?: number) {
  for (const block of note.value()) {
    const child = (block.children as { _key: string; text?: string }[] | undefined)?.find((c) =>
      c.text?.includes(words),
    );
    if (!child) continue;
    const path = [{ _key: block._key }, "children", { _key: child._key }];
    const point = { path, offset: offset ?? child.text?.length ?? 0 };
    await note.send({ type: "focus" }, { type: "select", at: { anchor: point, focus: point } });
    return;
  }
  throw new Error(`no text "${words}"`);
}
const undo = (note: Note, times: number) =>
  note.send(...Array.from({ length: times }, () => ({ type: "history.undo" }) as const));
/** Another writer changes `was` to `is` in the text as it stands. */
async function other(note: Note, was: string, is: string) {
  const now = note.written.at(-1) ?? NOTE;
  expect(now).toContain(was);
  await note.update(now.replace(was, is));
  // what others write waits until nobody types
  const words = is.replace(/[#*|]/g, "").trim().split("\n").at(-1) as string;
  await waitFor(() => expect(note.page.textContent).toContain(words), { timeout: 4000 });
}

test("Undo takes back one's own words after somebody else wrote elsewhere", async () => {
  const note = await opened(NOTE);
  await cursorIn(note, "The nights");
  await note.type(" Bring wood.");
  await note.becomes(NOTE.replace("cold.", "cold. Bring wood."));
  const times = note.written.length;
  await other(note, "came, see", "came at ten, see");
  await later(300);
  // what came from elsewhere is not written back
  expect(note.written).toHaveLength(times);
  await undo(note, 4);
  await note.becomes(NOTE.replace("came, see", "came at ten, see"));
});

test("Undo in a paragraph that somebody else wrote in takes back one's own words alone", async () => {
  const note = await opened(NOTE);
  await cursorIn(note, "The nights");
  await note.type(" Wood.");
  await note.becomes(NOTE.replace("cold.", "cold. Wood."));
  await other(note, "The nights", "In March the nights");
  await note.type(" Gas.");
  await undo(note, 4);
  await note.becomes(NOTE.replace("The nights", "In March the nights"));
});

test("Undo of words in a paragraph that somebody else made anew leaves theirs, and the cursor", async () => {
  const note = await opened(NOTE);
  await cursorIn(note, "The end");
  await note.type(" Wood.");
  await cursorIn(note, "The nights");
  await note.type(" Gas.");
  await note.becomes(NOTE.replace("cold.", "cold. Gas.").replace("end.", "end. Wood."));
  await other(note, "The nights are cold. Gas.", "The nights are *cold*. Gas!");
  await undo(note, 9);
  const theirs = NOTE.replace("The nights are cold.", "The nights are *cold*. Gas!");
  await note.becomes(theirs);
  expect(note.snapshot().selection).toBeTruthy();
});

test.each(["Theirs new", "Theirs *new*"])(
  "Undo of the Enter that began a paragraph leaves what somebody else wrote there: %s",
  async (theirs) => {
    const note = await opened(NOTE);
    await cursorIn(note, "The nights");
    await note.type(" Wood.\nGas.");
    await note.becomes(NOTE.replace("cold.", "cold. Wood.\n\nGas."));
    await other(note, "Gas.", theirs);
    await undo(note, 9);
    await later(400);
    expect(note.page.textContent).toContain("Theirs new");
  },
);

test("the cursor stays in its words when a block comes above it, or is taken away", async () => {
  const note = await opened(NOTE);
  await cursorIn(note, "The nights", 3);
  await other(note, "# Diary\n", "# Diary\n\nNew above\n");
  await note.type("X");
  await note.becomes(
    NOTE.replace("# Diary\n", "# Diary\n\nNew above\n").replace("The n", "TheX n"),
  );
  await note.update(
    (note.written.at(-1) ?? "").replace("New above\n\n", "").replace("- [ ] nails\n", ""),
  );
  await waitFor(() => expect(note.page.textContent).not.toContain("nails"), { timeout: 4000 });
  await note.type("Y");
  await note.becomes(NOTE.replace("- [ ] nails\n", "").replace("The n", "TheXY n"));
});

test("what others change is shown whatever it is, and never written back", async () => {
  const note = await opened(NOTE);
  const steps: [string, string][] = [
    ["# Diary", "## Our diary"],
    ["- [ ] ladder", "- [x] ladder"],
    ["| 1 | 2 |", "| 1 | 2 |\n| 3 | 4 |"],
    ["tags: [cabin]", "tags: [roof]"],
    ["*roofer*", "**roofer**"],
    ["(offer.md)", "(other.md)"],
    ["The end.", "```js\none()\n```"],
    ["The nights are cold.\n\n", ""],
  ];
  let now = NOTE;
  for (const [was, is] of steps) {
    expect(now).toContain(was);
    now = now.replace(was, is);
    await note.update(now);
  }
  await later(400);
  expect(note.written).toEqual([]);
  expect(screen.getByText("roof")).toBeTruthy();
  // an edit here then writes the rest as they left it
  await cursorIn(note, "ladder");
  await note.type("!");
  await note.becomes(now.replace("ladder", "ladder!"));
  await note.update("");
  await waitFor(() => expect(note.page.textContent).not.toContain("roofer"), { timeout: 4000 });
  await note.update("Again\n");
  await waitFor(() => expect(note.page.textContent).toContain("Again"), { timeout: 4000 });
  await cursorIn(note, "Again");
  await note.type("!");
  await note.becomes("Again!\n");
});

test("one Undo more than there is to take back leaves the cursor where it is", async () => {
  const note = await opened(NOTE);
  await cursorIn(note, "The nights");
  await note.type(" Saw nails");
  await undo(note, 8);
  await note.type("Hammer");
  await note.becomes(NOTE.replace("cold.", "cold.Hammer"));
});
