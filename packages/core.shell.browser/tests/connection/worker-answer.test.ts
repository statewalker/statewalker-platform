// What the tab's worker answers becomes a Response, one without a body too: a file written
// (`content.write`) is answered 204, and the page that waits for it must hear so.

import { expect, test } from "vitest";
import { responseOf } from "../../src/connection/worker-answer.js";

test("an answer with a body, and one whose status has none", async () => {
  const read = responseOf({ status: 200, type: "text/plain", body: "a" });
  expect([read.headers.get("content-type"), await read.text()]).toEqual(["text/plain", "a"]);
  for (const status of [204, 205, 304])
    expect(responseOf({ status, body: new ArrayBuffer(0) }).status).toBe(status);
});
