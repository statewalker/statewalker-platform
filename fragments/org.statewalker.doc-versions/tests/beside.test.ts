// Two versions of a document side by side, in org.statewalker.compare: their texts, read as the
// member who asks.

import compare from "@statewalker/fragment.compare";
import { ReadSide, type SideText } from "@statewalker/fragment.compare/api";
import { expect, test } from "vitest";
import { ID, SaveVersion } from "../src/api.js";
import { folder, onDisk, put, RT, start } from "./app.js";
import { docx } from "./fixtures.js";

const uri = "resource://p/report.docx";

test("a version's text and the document's now; refused with a part hidden from the caller", async () => {
  const dir = folder();
  put(dir, "report.docx", docx("Hello", { media: true }));
  const { h, alice, bob, ok, run } = await start([onDisk(dir)], [compare]);
  const { id } = await ok<{ id: string }>(alice, SaveVersion, { uri, message: "v1" });
  put(dir, "report.docx", docx("Hello again"));
  const read = (side: object) => ok<SideText>(bob, ReadSide, { side });
  const version = { uri, source: ID, version: id };
  const before = await read(version);
  const after = await read({ uri });
  expect(before.kind).toBe("document");
  expect(before.text).toContain("Hello");
  expect(before.text).not.toContain("again");
  expect(after.text).toContain("again");
  expect((await run(bob, ReadSide, { side: { ...version, version: "0".repeat(40) } })).code).toBe(
    "unreadable",
  );
  await h.api("runtime", RT, "setRules", [
    { path: `${uri}/word/media`, mode: "hidden", user: "bob" },
  ]);
  expect((await run(bob, ReadSide, { side: version })).status).toBe(403);
});
