// First questions from documents' names: what each rule finds, their order, and nothing invented
// where the names say nothing.

import type { Translate } from "@statewalker/system.l10n/api";
import { expect, test } from "vitest";
import {
  firstVisible,
  latestMeeting,
  latestQuarter,
  questionsOf,
  topics,
} from "../src/questions.js";

const t = Object.assign(
  (_key: string, english: string, params: Record<string, unknown> = {}) =>
    english.replace(/\{(\w+)\}/g, (_, name) => String(params[name])),
  { locale: "en" },
) as Translate;

test("a topic is what several names start with; one document alone is none", () => {
  expect(topics(["Dupont — offer", "Dupont - notes", "Martin - plan", "readme"])).toEqual([
    "Dupont",
  ]);
  expect(topics(["A - 1", "B - 1", "B - 2", "B - 3", "A - 2"])).toEqual(["B", "A"]);
});

test("the latest quarter and meeting win, however the names are sorted", () => {
  expect(latestQuarter(["2025-Q4", "2026-Q1", "Q3 2025"])).toBe("Q1 2026");
  expect(latestQuarter(["Q3", "plan 2026"])).toBeUndefined();
  expect(latestMeeting(["meeting 2026-10-02", "2026-11-05 meeting", "2027-01-01 party"])).toEqual(
    new Date("2026-11-05T00:00:00Z"),
  );
  expect(latestMeeting(["meeting 2026-99-99"])).toBeUndefined();
});

test("the questions, the most telling first", () => {
  const paths = [
    "resource://docs/clients/Dupont — offer.md",
    "resource://docs/clients/Dupont — notes.md",
    "resource://docs/figures/2026-Q3.md",
    "resource://docs/notes/meeting 2026-10-02.md",
    "resource://docs/notes/todo.md",
  ];
  expect(questionsOf(paths, ["clients", "notes"], t)).toEqual([
    "What's the status of Dupont?",
    "Summarise the Q3 2026 figures",
    "What did we agree at the meeting on October 2, 2026?",
    "What's still open on my todo list?",
  ]);
});

test("names that say nothing give a question about each folder; no document, none", () => {
  expect(questionsOf(["resource://docs/guide/setup.md"], ["guide"], t)).toEqual([
    "What is guide about?",
  ]);
  expect(questionsOf([], [], t)).toEqual([]);
});

test("each folder has its share of the names, and what is hidden takes none of it", async () => {
  async function* names(folder: string, count: number) {
    for (let i = 0; i < count; i++) yield `${folder}/${i}.md`;
  }
  const visible = async (uris: string[]) => uris.filter((u) => !u.includes("archive"));
  async function* both() {
    yield* names("resource://docs/archive", 700);
    yield* names("resource://docs/guide", 700);
  }
  const found = await firstVisible(both(), visible, 250);
  expect(found).toHaveLength(250);
  expect(found[0]).toBe("resource://docs/guide/0.md");
  expect(await firstVisible(names("resource://docs/archive", 9000), visible, 250)).toEqual([]);
  expect(await firstVisible(names("resource://docs/guide", 3), visible, 250)).toHaveLength(3);
});
