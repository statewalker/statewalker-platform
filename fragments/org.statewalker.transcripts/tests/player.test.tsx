// @vitest-environment jsdom
// The client half: the player beside what is said, without a browser's media (the kitchen sink plays
// it in one). The phrase being said is marked; a click or Enter plays from another.

import { ClientStub } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { activate, RecordingPlayer, start } from "../client/client.js";
import { addressOf, TooLarge } from "../client/media.js";
import { phraseAt, phraseWith } from "../client/said.js";
import { PLAYER, ReadPhrases, Transcribe } from "../src/api.js";

window.matchMedia ??= (() => ({ matches: false })) as never;
Element.prototype.scrollBy ??= () => {};
afterEach(cleanup);

const PHRASES = [
  { start: 0.4, end: 2, text: "Good morning, everybody." },
  { start: 2, end: 5, text: "The roof costs 4,000 euros." },
  { start: 65, end: 70, text: "We repair the roof in April." },
];

let n = 0;
/** The player over a model, and what its page runs, answered by `phrases`. */
function player(phrases: object) {
  const surfaceId = `player-${++n}`;
  const client = new ClientStub("test");
  const model = { title: "a.mp3", uri: "resource://notes/a.mp3", rev: "1", sound: true };
  vi.spyOn(client, "model").mockImplementation(((s: string) =>
    s === surfaceId ? model : undefined) as never);
  const acted = vi.spyOn(client, "run").mockResolvedValue(undefined as never);
  const run = vi.fn(async (id: string, _args?: object) =>
    id === ReadPhrases.id ? phrases : undefined,
  );
  start({ run } as never);
  render(
    <RecordingPlayer
      {...({ client, surfaceId, props: {}, node: {} } as unknown as ComponentProps)}
    />,
  );
  return { run, acted };
}

test("the component that its view names is registered", () => {
  const registered: string[] = [];
  activate({ component: (name: string) => void registered.push(name) } as never);
  expect(registered).toEqual([PLAYER]);
});

test("the phrase said at a time, and the one a search found", () => {
  expect([0, 0.4, 1.9, 2, 64, 65, 900].map((time) => phraseAt(PHRASES, time))).toEqual([
    -1, 0, 0, 1, 1, 2, 2,
  ]);
  expect(phraseAt([], 5)).toBe(-1);
  const has = (pattern: string, near?: string) => ({ pattern, flags: "iu", near });
  // a section begins before the phrase that has the words: the one the search showed
  expect(phraseWith(PHRASES, 0, has("roof"))).toBe(1);
  expect(phraseWith(PHRASES, 0, has("roof|april", "We repair the roof in April."))).toBe(2);
  expect(phraseWith(PHRASES, 2, has("nowhere"))).toBe(1);
  expect(phraseWith(PHRASES, 0)).toBe(0);
  // a place is in whole seconds: the phrase before is not in the section
  expect(
    phraseWith(
      [
        { start: 1.2, text: "roof" },
        { start: 9.8, text: "roof" },
      ],
      9,
      has("roof"),
    ),
  ).toBe(1);
});

test("the phrases are a list with their times; the arrows go through it and one is played", async () => {
  const { run } = player({ state: "heard", share: 1, text: "t", from: 0, phrases: PHRASES });
  const first = await screen.findByRole("button", { name: /Good morning/ });
  const all = screen.getAllByRole("button").filter((b) => b.closest("ol"));
  expect(all.map((b) => b.textContent)).toEqual([
    "0:00Good morning, everybody.",
    "0:02The roof costs 4,000 euros.",
    "1:05We repair the roof in April.",
  ]);
  // Tab stops at one of them
  expect(all.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
  first.focus();
  fireEvent.keyDown(first, { key: "End" });
  expect(document.activeElement).toBe(all[2]);
  fireEvent.keyDown(all[2] as Element, { key: "ArrowUp" });
  expect(document.activeElement).toBe(all[1]);
  fireEvent.click(all[1] as Element);
  expect(all.map((b) => b.getAttribute("aria-current"))).toEqual([null, "true", null]);
  fireEvent.click(screen.getByRole("button", { name: "Save as a New File…" }));
  expect(run).toHaveBeenCalledWith(Transcribe.id, {
    file: "resource://notes/a.mp3",
    choose: true,
  });
});

test("one that is not written down yet is on request", async () => {
  const its = { state: "unheard", share: 0, text: "", from: 0, phrases: [] };
  const { acted } = player(its);
  await screen.findByRole("button", { name: "Write It Down Now" });
  its.state = "hearing";
  fireEvent.click(await screen.findByRole("button", { name: "Write It Down Now" }));
  await waitFor(() =>
    expect(acted).toHaveBeenCalledWith(expect.any(String), { name: "hear", context: {} }),
  );
  expect(screen.queryByRole("button", { name: "Write It Down Now" })).toBeNull();
  expect(screen.getByText("What is said is being written down: 0 %")).toBeTruthy();
});

test("when nothing came of it, it can be asked for again", async () => {
  const { acted } = player({ state: "unheard", share: 0.4, text: "t", from: 0, phrases: PHRASES });
  const button = () => screen.findByRole("button", { name: "Write It Down Now" });
  fireEvent.click(await button());
  await waitFor(() => expect(acted).toHaveBeenCalledTimes(1));
  // the next answer says that no job is at work
  fireEvent.click(await button());
  await waitFor(() => expect(acted).toHaveBeenCalledTimes(2));
});

test("it says where the sound goes when a service hears it", async () => {
  player({ state: "unheard", share: 0, text: "", from: 0, phrases: [], to: "api.openai.com" });
  await screen.findByRole("button", { name: "Write It Down Now" });
  expect(screen.getByText("The sound is sent to api.openai.com for that.")).toBeTruthy();
});

test("without a ServiceWorker the file is loaded whole, part by part, unless it is too large", async () => {
  const bytes = new Uint8Array(9 * 1024 * 1024).fill(7);
  let blob: Blob | undefined;
  URL.createObjectURL = (its) => {
    blob = its as Blob;
    return "blob:x";
  };
  URL.revokeObjectURL = vi.fn();
  const ranges: number[] = [];
  const content = {
    read: async () => undefined,
    range: async (_uri: string, start: number, length: number) => {
      ranges.push(start);
      return { bytes: bytes.subarray(start, start + length), size: bytes.length };
    },
  };
  const loaded: number[] = [];
  const of = (its: object) =>
    addressOf(
      window,
      { uri: "resource://notes/a.mp3", type: "audio/mpeg", content: its as never },
      (percent) => loaded.push(percent),
    );
  const { url, close } = await of(content);
  expect(url).toBe("blob:x");
  expect(blob?.size).toBe(bytes.length);
  expect(ranges).toEqual([0, 4, 8].map((mb) => mb * 1024 * 1024));
  expect(loaded).toEqual([44, 88, 100]);
  close();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  await expect(of({ ...content, range: async () => ({ bytes, size: 2 ** 31 }) })).rejects.toThrow(
    TooLarge,
  );
});
