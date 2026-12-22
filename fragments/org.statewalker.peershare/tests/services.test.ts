// A Sharer's Services (sandclaw's peershare.share sharer tests): each kind shares only the targets
// it can reach, ids come from names, and there is exactly one Default while there is any Service.

import { describe, expect, test } from "vitest";
import type { Sharer } from "../src/api.js";
import { add, EMPTY, edit, Refused, remove, setDefault, toggle } from "../src/services.js";

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof Refused ? e.reason : String(e);
  }
  return "accepted";
};

const defaults = (s: Sharer) => s.services.filter((x) => x.isDefault).map((x) => x.id);

describe("which targets a kind may share", () => {
  test.each([
    ["bridged", "http://localhost:5173", "accepted"],
    ["bridged", "http://192.168.1.20:8080", "accepted"],
    ["bridged", "http://app.localhost:3000", "accepted"],
    ["bridged", "https://example.org", "remote-is-direct"],
    ["bridged", "http://8.8.8.8", "not-local"],
    ["direct", "https://example.org", "accepted"],
    ["direct", "http://example.org", "needs-https"],
    ["direct", "http://localhost:5173", "local-needs-bridge"],
    ["direct", "https://1.2.3.4", "needs-domain-name"],
    ["direct", "ftp://example.org", "not-http"],
    ["direct", "nonsense", "not-a-url"],
    ["tunnel", "https://example.org", "unknown-kind"],
  ])("%s %s: %s", (kind, target, expected) => {
    expect(refusal(() => add(EMPTY, { name: "App", kind: kind as never, target }))).toBe(expected);
  });

  test("a Service needs a name", () => {
    expect(refusal(() => add(EMPTY, { name: " ", kind: "direct", target: "https://a.org" }))).toBe(
      "needs-name",
    );
  });
});

test("ids come from names, unique; the first Service is the Default", () => {
  let s = add(EMPTY, { name: "Dev server", kind: "bridged", target: "http://localhost:5173" });
  expect(s.id).toBe("dev-server");
  s = add(s.sharer, { name: "Dev  Server!", kind: "direct", target: "https://a.org" });
  expect(s.id).toBe("dev-server-2");
  expect(defaults(s.sharer)).toEqual(["dev-server"]);
  expect(s.sharer.services.every((x) => x.enabled)).toBe(true);
});

test("one Default: taken by a new Default, handed on when edited off or removed", () => {
  let sharer = add(EMPTY, { name: "A", kind: "direct", target: "https://a.org" }).sharer;
  sharer = add(sharer, {
    name: "B",
    kind: "direct",
    target: "https://b.org",
    isDefault: true,
  }).sharer;
  expect(defaults(sharer)).toEqual(["b"]);
  sharer = edit(sharer, "b", {
    name: "B",
    kind: "direct",
    target: "https://b.org",
    isDefault: false,
  });
  expect(defaults(sharer)).toEqual(["a"]);
  sharer = setDefault(sharer, "b");
  expect(defaults(sharer)).toEqual(["b"]);
  sharer = remove(sharer, "b");
  expect(defaults(sharer)).toEqual(["a"]);
  sharer = remove(sharer, "a");
  expect(sharer.services).toEqual([]);
});

test("a name is used once, whatever its case; a Service keeps its own", () => {
  const draft = { name: "Docs", kind: "direct" as const, target: "https://a.org" };
  let sharer = add(EMPTY, draft).sharer;
  expect(refusal(() => add(sharer, { ...draft, name: " docs " }))).toBe("name-taken");
  sharer = add(sharer, { ...draft, name: "Wiki" }).sharer;
  expect(refusal(() => edit(sharer, "wiki", { ...draft, name: "DOCS" }))).toBe("name-taken");
  expect(edit(sharer, "wiki", { ...draft, name: "WIKI" }).services[1]?.name).toBe("WIKI");
});

test("an edit keeps the id and the switch; toggling pauses a Service; unknown ids are refused", () => {
  let sharer = add(EMPTY, { name: "A", kind: "direct", target: "https://a.org" }).sharer;
  sharer = toggle(sharer, "a", false);
  sharer = edit(sharer, "a", { name: "Renamed", kind: "bridged", target: "http://localhost:1" });
  expect(sharer.services[0]).toMatchObject({
    id: "a",
    name: "Renamed",
    kind: "bridged",
    enabled: false,
    isDefault: true,
  });
  expect(refusal(() => remove(sharer, "zz"))).toBe("unknown-service");
  expect(refusal(() => toggle(sharer, "zz", true))).toBe("unknown-service");
  expect(
    refusal(() => edit(sharer, "a", { name: "A", kind: "direct", target: "http://a.org" })),
  ).toBe("needs-https");
});
