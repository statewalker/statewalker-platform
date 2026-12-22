// Tokens and the authorizer, on their own: the edge and the app runtime use them through
// the applications (apps/files's tests/auth.test.ts drives them end to end).

import { generateKeypair } from "@statewalker/webrun-biscuit";
import { describe, expect, test } from "vitest";
import { AuthError } from "../../src/access/index.js";
import {
  attenuate,
  authorize,
  authorizeProfileWrite,
  bearer,
  type Facts,
  hex,
  issueToken,
  revocationId,
  verifyToken,
} from "../../src/access/tokens.js";

const root = generateKeypair();
const SECRET = hex(root.secretKey);
const PUBLIC = hex(root.publicKey);
const NOW = Date.parse("2026-12-14T12:00:00Z");

const facts = (over: Partial<Facts> = {}): Facts => ({
  runtime: "alice/notes",
  owner: "alice",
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

describe("tokens", () => {
  test("a token gives its user while it holds, and a 401 once expired", () => {
    const token = issueToken(SECRET, "alice", { ttl: 60_000, now: NOW });
    expect(verifyToken(token, PUBLIC, NOW).user).toBe("alice");
    expect(() => verifyToken(token, PUBLIC, NOW + 60_000)).toThrow("The token expired");
  });

  test("no token, or one of another key, is a 401", () => {
    const other = generateKeypair();
    const foreign = issueToken(hex(other.secretKey), "alice", { now: NOW });
    expect(status(() => verifyToken(undefined, PUBLIC, NOW))).toBe(401);
    expect(() => verifyToken(foreign, PUBLIC, NOW)).toThrow("Not a token of this platform");
  });

  test("the bearer comes from the Authorization header, else from ?token=", () => {
    const header = new Request("http://x/", { headers: { authorization: "Bearer abc" } });
    expect(bearer(header)).toBe("abc");
    expect(bearer(new Request("http://x/ws?token=def"))).toBe("def");
    expect(bearer(new Request("http://x/"))).toBeUndefined();
  });
});

describe("authorize", () => {
  const alice = issueToken(SECRET, "alice", { now: NOW });
  const bob = issueToken(SECRET, "bob", { now: NOW });

  test("the owner holds admin on their own runtime; others hold what the access list gives", () => {
    expect(authorize(alice, PUBLIC, facts({ needs: "admin" }), NOW)).toBe("alice");
    expect(status(() => authorize(bob, PUBLIC, facts(), NOW))).toBe(403);
    expect(authorize(bob, PUBLIC, facts({ rights: { bob: "read" } }), NOW)).toBe("bob");
    expect(() =>
      authorize(bob, PUBLIC, facts({ needs: "write", rights: { bob: "read" } }), NOW),
    ).toThrow("bob may not run on alice/notes");
  });

  test("an attenuated token keeps only what its checks allow", () => {
    const agent = attenuate(alice, 'check if operation("run"), command($c), class($c, "read");');
    const read = { id: "system.files/read", access: "read" as const, expose: ["agent"] };
    const write = { id: "system.files/write", access: "write" as const, expose: ["agent"] };
    expect(authorize(agent, PUBLIC, facts({ command: read }), NOW)).toBe("alice");
    expect(() => authorize(agent, PUBLIC, facts({ needs: "write", command: write }), NOW)).toThrow(
      "alice may not run system.files/write on alice/notes",
    );
  });

  test("a block added later cannot grant: a right in it counts for nothing", () => {
    const forged = attenuate(bob, 'right("bob", "alice/notes", "admin");');
    expect(status(() => authorize(forged, PUBLIC, facts(), NOW))).toBe(403);
  });

  test("a revoked token, and one narrowed from it, are 401s", () => {
    // revocationId verifies against the clock, so these tokens are issued now
    const now = Date.now();
    const fresh = issueToken(SECRET, "alice", { now });
    const id = revocationId(fresh, PUBLIC);
    const narrowed = attenuate(fresh, 'check if operation("run");');
    expect(status(() => authorize(fresh, PUBLIC, facts({ revoked: [id] }), now))).toBe(401);
    expect(status(() => authorize(narrowed, PUBLIC, facts({ revoked: [id] }), now))).toBe(401);
    // the narrowed token's own id revokes it alone
    const own = revocationId(narrowed, PUBLIC);
    expect(authorize(fresh, PUBLIC, facts({ revoked: [own] }), now)).toBe("alice");
  });
});

describe("authorizeProfileWrite", () => {
  const alice = issueToken(SECRET, "alice", { now: NOW });

  test("only the owner's own token writes their profile", () => {
    const bob = issueToken(SECRET, "bob", { now: NOW });
    expect(authorizeProfileWrite(alice, PUBLIC, "alice", { now: NOW })).toBe("alice");
    expect(() => authorizeProfileWrite(bob, PUBLIC, "alice", { now: NOW })).toThrow(
      "bob may not write alice's profile",
    );
    expect(status(() => authorizeProfileWrite(undefined, PUBLIC, "alice", { now: NOW }))).toBe(401);
  });

  test("a token narrowed to other operations fails its own checks", () => {
    const runOnly = attenuate(alice, 'check if operation("run");');
    expect(status(() => authorizeProfileWrite(runOnly, PUBLIC, "alice", { now: NOW }))).toBe(403);
  });
});
