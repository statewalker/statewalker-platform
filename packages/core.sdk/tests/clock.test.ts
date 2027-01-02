import { expect, test } from "vitest";
import { clock } from "../src/clock.js";

test("a time is read as people write it, with hours only where there are some", () => {
  expect([0, 59.9, 61, 3723].map(clock)).toEqual(["0:00", "0:59", "1:01", "1:02:03"]);
});
