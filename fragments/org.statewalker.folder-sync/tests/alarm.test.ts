// The server part's clock, alone: a runtime half that does not answer (the fragment was removed, its
// instance stays) is asked less and less often, and as before once it answers.

import { afterEach, expect, test, vi } from "vitest";
import { server } from "../src/server.js";

afterEach(() => vi.restoreAllMocks());

test("nobody answers: asked again after a minute, two, four…, a day at most", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const kept: Record<string, number> = { wake: 0, unanswered: 0 };
  let waits: number[] = [];
  let answers = false;
  const context = {
    state: {
      get: (key: string) => kept[key],
      put: (key: string, value: number) => {
        kept[key] = value;
      },
    },
    alarm: { set: (at: number) => waits.push((at - 1_000_000) / 60_000) },
    ask: async () => {
      if (!answers) throw new Error("answers no calls back here");
      return 60_000 * 15;
    },
    appRuntime: "alice/sync",
  };
  // biome-ignore lint/suspicious/noExplicitAny: only what the alarm uses of its context
  const ring = () => server.alarm(context as any);
  for (let i = 0; i < 13; i++) await ring();
  expect(waits.slice(0, 4)).toEqual([1, 2, 4, 8]);
  expect(waits.slice(-2)).toEqual([1440, 1440]);
  waits = [];
  answers = true;
  await ring();
  answers = false;
  await ring();
  expect(waits).toEqual([15, 1]);
});
