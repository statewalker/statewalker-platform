// @vitest-environment node
// The page's narrowed link (statewalker/statewalker-root#848): the page's session token with one
// more block, which the runtime's authorizer checks. What it runs carries the narrowed token, the
// granted command passes and another is refused; revoking sends the narrowed token to the
// runtime's `revoke` under the page's own token.

import { authorize, hex, issueToken, revocationId } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { narrower } from "../../src/connection/narrow.js";

const keys = generateKeypair();
const SECRET = hex(keys.secretKey);
const PUBLIC = hex(keys.publicKey);

const facts = (command: string, revoked: string[] = []) => ({
  runtime: "alice/sandbox",
  owner: "alice",
  operation: "run",
  needs: "read" as const,
  command: { id: command, access: "read" as const, expose: ["agent"] },
  rights: {},
  revoked,
});

test("runs under the narrowed token: the granted command passes, another is refused", async () => {
  const session = issueToken(SECRET, "alice");
  const calls: { token: string; method: string; args: unknown[] }[] = [];
  const narrow = narrower({
    token: async () => session,
    call: async (token, method, ...args) => {
      calls.push({ token, method, args });
      return "ok";
    },
  });
  const link = await narrow('granted({c0}); check if operation("run"), command($c), granted($c);', {
    c0: "org.statewalker.notes/list",
  });
  expect(await link.run("org.statewalker.notes/list", {})).toBe("ok");
  const [sent] = calls;
  expect(sent?.method).toBe("run");
  expect(sent?.args).toEqual(["org.statewalker.notes/list", {}]);
  expect(sent?.token).not.toBe(session);
  // the runtime's authorizer: the narrowed token holds for the granted command only
  expect(authorize(sent?.token, PUBLIC, facts("org.statewalker.notes/list"))).toBe("alice");
  expect(() => authorize(sent?.token, PUBLIC, facts("org.statewalker.notes/add"))).toThrow(
    /may not run/,
  );
  // a `granted` fact in the narrowing names nothing the session gives: no command, no right
  expect(() => authorize(sent?.token, PUBLIC, { ...facts("x/y"), command: undefined })).toThrow();
});

test("an empty narrowing refuses every command", async () => {
  const session = issueToken(SECRET, "alice");
  let sent = "";
  const narrow = narrower({
    token: async () => session,
    call: async (token) => {
      sent = token;
    },
  });
  const link = await narrow('check if operation("run"), command($c), granted($c);');
  await link.run("org.statewalker.notes/list", {});
  expect(() => authorize(sent, PUBLIC, facts("org.statewalker.notes/list"))).toThrow(/may not/);
});

test("revoke sends the narrowed token to the runtime's revoke, under the page's own token", async () => {
  const session = issueToken(SECRET, "alice");
  const calls: { token: string; method: string; args: unknown[] }[] = [];
  const narrow = narrower({
    token: async () => session,
    call: async (token, method, ...args) => {
      calls.push({ token, method, args });
    },
  });
  const link = await narrow("granted({c0}); check if command($c), granted($c);", {
    c0: "org.statewalker.notes/list",
  });
  await link.run("org.statewalker.notes/list");
  await link.revoke();
  const narrowed = calls[0]?.token as string;
  expect(calls[1]).toEqual({ token: session, method: "revoke", args: [narrowed] });
  // once its id is revoked, the authorizer refuses it (a 401)
  const revoked = [revocationId(narrowed, PUBLIC)];
  expect(() => authorize(narrowed, PUBLIC, facts("org.statewalker.notes/list", revoked))).toThrow(
    /revoked/,
  );
  // and the session token itself still holds
  expect(authorize(session, PUBLIC, facts("org.statewalker.notes/list", revoked))).toBe("alice");
});

test("outlives the page's session: the next one is narrowed, and revoking ends both", async () => {
  let session = issueToken(SECRET, "alice");
  const calls: { token: string; method: string; args: unknown[] }[] = [];
  const narrow = narrower({
    token: async () => session,
    call: async (token, method, ...args) => {
      calls.push({ token, method, args });
    },
  });
  const link = await narrow("granted({c0}); check if command($c), granted($c);", {
    c0: "org.statewalker.notes/list",
  });
  await link.run("org.statewalker.notes/list");
  session = issueToken(SECRET, "alice"); // the page signed in again
  await link.run("org.statewalker.notes/list");
  const [first, second] = calls.map((c) => c.token) as [string, string];
  expect(second).not.toBe(first);
  expect(second).not.toBe(session);
  expect(() => authorize(second, PUBLIC, facts("org.statewalker.notes/add"))).toThrow(
    /may not run/,
  );
  await link.revoke();
  expect(calls.slice(2)).toEqual([
    { token: session, method: "revoke", args: [first] },
    { token: session, method: "revoke", args: [second] },
  ]);
  // revoked, it takes no other session
  session = issueToken(SECRET, "alice");
  await link.run("org.statewalker.notes/list");
  expect(calls.at(-1)?.token).toBe(second);
});

test("revoking a link whose token expired is done; another failure is told", async () => {
  let status = 401;
  const narrow = narrower({
    token: async () => issueToken(SECRET, "alice"),
    call: () => Promise.reject(Object.assign(new Error("refused"), { status })),
  });
  await (await narrow("check if true;")).revoke();
  status = 500;
  await expect((await narrow("check if true;")).revoke()).rejects.toThrow("refused");
});
