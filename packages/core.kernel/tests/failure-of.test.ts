// A client's error for a failed reply of the edge (statewalker/statewalker-root#1006): the
// envelope `{ error: { code, message, data? } }` as a `CommandFailure` with the reply's status.

import { expect, test } from "vitest";
import { CommandFailure, failureOf } from "../src/index.js";

test("an envelope becomes a CommandFailure with its code, message, data and status", () => {
  const failure = failureOf(
    { error: { code: "not-found", message: 'No note "n9"', data: { id: "n9" } } },
    422,
    "org.example/find",
  );
  expect(failure).toBeInstanceOf(CommandFailure);
  expect(failure).toMatchObject({
    command: "org.example/find",
    code: "not-found",
    message: 'No note "n9"',
    data: { id: "n9" },
    status: 422,
  });
  expect(failure.toJSON()).toEqual({
    code: "not-found",
    message: 'No note "n9"',
    data: { id: "n9" },
  });
});

test("a body without an envelope is internal, its text the message", () => {
  expect(failureOf({ error: "Gone" }, 500)).toMatchObject({ code: "internal", message: "Gone" });
  expect(failureOf(undefined, 502)).toMatchObject({ code: "internal", message: "HTTP 502" });
  expect(failureOf({ error: { code: "internal", message: "x" } }, 500).data).toBeUndefined();
});
