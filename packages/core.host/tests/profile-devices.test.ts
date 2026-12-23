// The devices of a name taken before the host kept devices: only the person's key is stored.

import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { ProfileCell } from "../src/profile-cell.js";

function before() {
  const db = new DatabaseSync(":memory:");
  const exec = (query: string, ...bindings: unknown[]) => {
    const rows = db.prepare(query).all(...(bindings as never[]));
    return { toArray: () => rows as Record<string, unknown>[] };
  };
  const cell = new ProfileCell({ sql: { exec } } as never);
  cell.kv.put("identity/person", "first");
  return cell;
}

test("the key is its one device: it signs in, and cannot be removed", () => {
  const cell = before();
  expect(cell.devices()).toEqual([{ key: "first", label: "" }]);
  expect(cell.removeDevice("first")).toBe("last");
  expect(cell.personOf("first", { label: "Laptop" }, 5)).toBe("first");
  expect(cell.devices()).toEqual([{ key: "first", label: "Laptop", seen: 5 }]);
  expect(cell.personOf("other")).toBeUndefined();
});

test("linking another keeps the first one, which can then go", () => {
  const cell = before();
  const { link, ticket } = cell.startLink("first");
  const opened = cell.openLink(link, { key: "second", label: "Phone" });
  if (typeof opened === "string") throw new Error(opened);
  cell.answerLink(opened.ticket, true);
  cell.answerLink(ticket, true, { by: "first", device: "second" });
  expect(cell.devices().map((d) => d.key)).toEqual(["first", "second"]);
  expect(cell.removeDevice("first")).toBe("removed");
  expect(cell.personOf("first")).toBeUndefined();
  // access lists still name the person by the first key
  expect(cell.personOf("second")).toBe("first");
});
