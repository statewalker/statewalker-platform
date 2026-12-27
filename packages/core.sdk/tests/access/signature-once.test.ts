// A token's signature is checked once, whoever asks again (statewalker/statewalker-platform#742):
// the check takes milliseconds, and every call of a session brings the same token. Only the
// signature is remembered: its time, its revocation and its rights are looked at on each call.

import { Biscuit, generateKeypair } from "@statewalker/webrun-biscuit";
import { afterEach, expect, test, vi } from "vitest";
import {
  attenuate,
  authorized,
  hex,
  issueToken,
  revocationId,
  verifyToken,
} from "../../src/access/tokens.js";

const pair = () => {
  const keys = generateKeypair();
  return { secret: hex(keys.secretKey), pub: hex(keys.publicKey) };
};
const { secret, pub } = pair();
const facts = {
  runtime: "alice/notes",
  owner: "alice",
  operation: "describe",
  needs: "read" as const,
  rights: {},
};

afterEach(() => vi.restoreAllMocks());

test("a session's calls check its signature once; another token's is its own", () => {
  const verify = vi.spyOn(Biscuit.prototype, "verify");
  const token = issueToken(secret, "alice");
  for (let i = 0; i < 5; i++) {
    expect(verifyToken(token, pub).user).toBe("alice");
    expect(authorized(token, pub, facts).user).toBe("alice");
  }
  expect(verify).toHaveBeenCalledTimes(1);
  expect(verifyToken(issueToken(secret, "bob"), pub).user).toBe("bob");
  expect(verify).toHaveBeenCalledTimes(2);
});

test("a remembered token still expires, is still revoked, and has only the rights of the moment", () => {
  const token = issueToken(secret, "alice", { ttl: 60_000 });
  const revoked = [revocationId(token, pub)];
  expect(authorized(token, pub, facts).user).toBe("alice");
  expect(() => verifyToken(token, pub, Date.now() + 61_000)).toThrow("expired");
  expect(() => authorized(token, pub, { ...facts, revoked })).toThrow("revoked");
  expect(() => authorized(token, pub, { ...facts, owner: "bob" })).toThrow("may not");
  const narrowed = attenuate(token, 'check if operation("run");');
  expect(verifyToken(narrowed, pub).user).toBe("alice");
  expect(() => authorized(narrowed, pub, facts)).toThrow("may not");
});

test("a token holds for the key it was checked with only; a refused one is not remembered", () => {
  const token = issueToken(secret, "alice");
  expect(verifyToken(token, pub).user).toBe("alice");
  const other = pair();
  expect(() => verifyToken(token, other.pub)).toThrow("Not a token");
  const forged = issueToken(other.secret, "alice");
  const verify = vi.spyOn(Biscuit.prototype, "verify");
  for (let i = 0; i < 2; i++) expect(() => verifyToken(forged, pub)).toThrow("Not a token");
  expect(verify).toHaveBeenCalledTimes(2);
});

test("what a caller gets of a remembered token is its own: changing it changes nothing for others", () => {
  const token = issueToken(secret, "carol", { teams: ["staff"] });
  const got = verifyToken(token, pub);
  expect(got).not.toHaveProperty("verified");
  got.user = "alice";
  got.teams.push("alice");
  expect(verifyToken(token, pub)).toMatchObject({ user: "carol", teams: ["staff"] });
  expect(() => authorized(token, pub, facts)).toThrow("may not");
  expect(verifyToken(token, pub).isRevoked(new Set([revocationId(token, pub)]))).toBe(true);
});
