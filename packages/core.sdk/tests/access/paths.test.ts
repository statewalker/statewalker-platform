// Identity and access (statewalker/statewalker-root#740): roles, teams, path rules compiled once
// per request into a predicate, and the safety net that drops what a principal may not read.

import { generateKeypair } from "@statewalker/webrun-biscuit";
import { describe, expect, test } from "vitest";
import {
  AuthError,
  levelOf,
  memberLevel,
  type PathRule,
  pathAccess,
  redact,
  resourceOf,
} from "../../src/access/index.js";
import { principalOf } from "../../src/access/sign-in.js";
import { authorize, type Facts, hex, issueToken, verifyToken } from "../../src/access/tokens.js";

const root = generateKeypair();
const SECRET = hex(root.secretKey);
const PUBLIC = hex(root.publicKey);

const facts = (over: Partial<Facts> = {}): Facts => ({
  runtime: "acme/notes",
  owner: "acme",
  operation: "run",
  needs: "read",
  rights: {},
  ...over,
});

const status = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    if (e instanceof AuthError) return e.status;
    throw e;
  }
  return "ok";
};

describe("roles and teams", () => {
  test("roles are the access list's names for the levels", () => {
    expect(levelOf("owner")).toBe("admin");
    expect(levelOf("editor")).toBe("write");
    expect(levelOf("viewer")).toBe("read");
    expect(levelOf("write")).toBe("write");
    expect(() => levelOf("root" as never)).toThrow(/role/);
  });

  test("a team owns a runtime: its members' tokens hold admin, others' nothing", () => {
    const carol = issueToken(SECRET, "carol", { teams: ["acme"] });
    const dave = issueToken(SECRET, "dave");
    expect(verifyToken(carol, PUBLIC).teams).toEqual(["acme"]);
    const admin = facts({ operation: "share", needs: "admin" });
    expect(status(() => authorize(carol, PUBLIC, admin))).toBe("ok");
    expect(status(() => authorize(dave, PUBLIC, admin))).toBe(403);
  });

  test("a team in the access list gives its members the team's level", () => {
    const carol = issueToken(SECRET, "carol", { teams: ["writers"] });
    const rights = { writers: "write" as const };
    expect(status(() => authorize(carol, PUBLIC, facts({ needs: "write", rights })))).toBe("ok");
    expect(status(() => authorize(carol, PUBLIC, facts({ needs: "admin", rights })))).toBe(403);
    expect(memberLevel({ user: "carol", teams: ["writers"] }, "acme", rights)).toBe("write");
    expect(memberLevel({ user: "carol", teams: ["acme"] }, "acme", rights)).toBe("admin");
    expect(memberLevel({ user: "eve" }, "acme", rights)).toBeUndefined();
  });

  test("a team claimed in a narrowing block counts for nothing", async () => {
    const { attenuate } = await import("../../src/access/tokens.js");
    const eve = attenuate(issueToken(SECRET, "eve"), 'team("acme"); check if true;');
    expect(verifyToken(eve, PUBLIC).teams).toEqual([]);
    expect(status(() => authorize(eve, PUBLIC, facts({ needs: "read" })))).toBe(403);
  });
});

describe("path rules", () => {
  const rules = [
    { path: "resource://notes/private", mode: "hidden" as const },
    { path: "resource://notes/private/shared.md", mode: "read" as const, user: "bob" },
    { path: "resource://notes/docs", mode: "read" as const, role: "editor" as const },
    { path: "resource://notes/**/*.secret", mode: "hidden" as const, role: "viewer" as const },
  ];

  test("the most specific rule naming the principal wins, and never widens", () => {
    const bob = pathAccess(rules, { user: "bob", level: "write" });
    expect(bob("resource://notes/readme.md")).toBe("write");
    expect(bob("resource://notes/private")).toBe("hidden");
    expect(bob("resource://notes/private/plan.md")).toBe("hidden");
    expect(bob("resource://notes/private/shared.md")).toBe("read");
    expect(bob("resource://notes/privateer.md")).toBe("write"); // boundary-aware
    expect(bob("resource://notes/docs/a.md")).toBe("read"); // editor → read here
    const viewer = pathAccess(rules, { user: "vic", level: "read" });
    expect(viewer("resource://notes/docs/a.md")).toBe("read");
    expect(viewer("resource://notes/a/b/key.secret")).toBe("hidden");
    expect(viewer("resource://notes/a/b/key.secret/inner")).toBe("hidden"); // under a hidden one
    // a rule never gives more than the access list does
    const up = pathAccess([{ path: "resource://notes/x", mode: "write" }], {
      user: "vic",
      level: "read",
    });
    expect(up("resource://notes/x/a.md")).toBe("read");
  });

  test("a team's rule applies to its members; a view URI is its resource's", () => {
    const check = pathAccess([{ path: "resource://notes/hr", mode: "hidden", user: "staff" }], {
      user: "carol",
      teams: ["staff"],
      level: "write",
    });
    expect(check("resource+html://notes/hr/pay.md?x=1")).toBe("hidden");
    expect(resourceOf("resource+outline://notes/a.md#h1")).toBe("resource://notes/a.md");
    expect(resourceOf("resource://notes/")).toBe("resource://notes");
    expect(resourceOf("resource://notes/a/%2E%2E%2Fb//c/%2Fd/./e")).toBe(
      "resource://notes/b/c/d/e",
    );
  });
});

describe("the safety net", () => {
  const hidden = (uri: string) => uri.startsWith("resource://notes/private");
  const visible = (uri: string) => !hidden(resourceOf(uri));

  test("drops hidden URIs from lists, nulls them in fields, keeps the rest", () => {
    const value = {
      entries: [
        { uri: "resource://notes/a.md", name: "a.md" },
        { uri: "resource://notes/private/b.md", name: "b.md" },
      ],
      recent: ["resource://notes/a.md", "resource+html://notes/private/c.md"],
      selected: "resource://notes/private/b.md",
      text: "plain text resource://notes/private/b.md is not parsed",
      byUri: { "resource://notes/private/b.md": 1, "resource://notes/a.md": 2 },
    };
    expect(redact(value, visible)).toEqual({
      entries: [{ uri: "resource://notes/a.md", name: "a.md" }],
      recent: ["resource://notes/a.md"],
      selected: null,
      text: "plain text resource://notes/private/b.md is not parsed",
      byUri: { "resource://notes/a.md": 2 },
    });
  });

  test("a value that is itself hidden is undefined; ids that embed a URI count", () => {
    expect(redact("resource://notes/private/b.md", visible)).toBeUndefined();
    expect(redact({ uri: "resource://notes/private/b.md" }, visible)).toBeUndefined();
    expect(
      redact(
        [{ surfaceId: "editor:resource://notes/private/b.md#2" }, { surfaceId: "x" }],
        visible,
      ),
    ).toEqual([{ surfaceId: "x" }]);
  });
});

describe("someone who signed in with a key", () => {
  const key = principalOf("k1");
  const bob = { user: "bob", teams: [key, "staff"] };

  test("has access by their key and their teams, never by their user name", () => {
    expect(memberLevel(bob, "acme", { bob: "admin" })).toBeUndefined();
    expect(memberLevel(bob, "acme", { bob: "admin", [key]: "write", staff: "read" })).toBe("write");
    expect(memberLevel(bob, "bob", {})).toBe("admin"); // their own runtime follows the name
    const token = issueToken(SECRET, "bob", { person: "k1", teams: ["staff"] });
    const may = (rights: Facts["rights"]) =>
      status(() => authorize(token, PUBLIC, facts({ rights })));
    expect(may({ bob: "admin" })).toBe(403);
    expect(may({ [key]: "read" })).toBe("ok");
    expect(may({ staff: "read" })).toBe("ok");
    // another host's key signs nothing here
    const other = hex(generateKeypair().secretKey);
    const foreign = issueToken(other, "bob", { person: "k1" });
    expect(status(() => authorize(foreign, PUBLIC, facts({ rights: { [key]: "admin" } })))).toBe(
      401,
    );
  });

  test("a path rule with their user name only narrows what the others give", () => {
    const subject = { ...bob, level: "write" as const };
    const at = (rules: PathRule[]) => pathAccess(rules, subject)("resource://notes/hr/a.md");
    const all = { path: "resource://notes", mode: "hidden" } as const;
    const hr = { path: "resource://notes/hr" };
    expect(at([{ ...hr, mode: "hidden", user: "bob" }])).toBe("hidden");
    expect(
      at([
        { ...hr, mode: "hidden", user: "bob" },
        { ...hr, mode: "write", user: key },
      ]),
    ).toBe("hidden");
    expect(at([all, { ...hr, mode: "write", user: "bob" }])).toBe("hidden");
    expect(at([all, { ...hr, mode: "write", user: key }])).toBe("write");
  });
});
