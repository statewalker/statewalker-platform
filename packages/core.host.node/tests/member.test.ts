// A member's principal and rules without their call (statewalker/statewalker-root#787): code that
// acts for a member when no call of theirs runs (a view of theirs loading, reloaded after someone
// else's act) asks the runtime for the member's level now, from the owner and the access list,
// with the teams their latest token here named (`RuntimeApi.member`), and for their path rules
// (`AccessApi.ofMember`). A level changed since is the new one; a team's grant counts; one who
// is no longer a member is refused.

import { issueToken } from "@statewalker/core.app-runtime/access";
import {
  Access,
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  type Principal,
  type ResourceAccess,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import "../src/backends.js";

import { s } from "@statewalker/core.kernel/schema";
import { localHost } from "../src/index.js";

/** The member `user` as the runtime knows them now, and what they may do at `uri`. */
const MemberOf = commandToken("org.example.members/member-of", {
  title: "Member of",
  access: "read",
  input: s.json<{ user: string; uri: string }>({ type: "object" }),
  output: s.json<{ principal: Principal; access: ResourceAccess }>({ type: "object" }),
});
const members = defineFragment({
  id: "org.example.members",
  contributes: [
    command(MemberOf, async (scope, { user, uri }) => ({
      principal: scope.runtime.member(user),
      access: (scope.workspace.require(Access).ofMember?.(user) ?? (() => "admin"))(uri),
    })),
  ],
});
const app: Application = {
  id: "org.example.app.members",
  version: "1.0.0",
  fragments: [members.id],
};
const RT = "alice/members";

async function setUp() {
  const h = localHost(newCatalog([app], [members]));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const secret = (h.env as unknown as { AUTH_SECRET_KEY: string }).AUTH_SECRET_KEY;
  const call = async (token: string, method: string, args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    // the envelope's message (statewalker/statewalker-root#1006)
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  const memberOf = async (user: string, uri = "fsm-example://a/b") =>
    call(alice, "run", [MemberOf.id, { user, uri }]);
  return { h, alice, secret, call, memberOf };
}

test("a member's level is the access list's now, changed or taken back", async () => {
  const { h, memberOf } = await setUp();
  expect((await memberOf("alice")).value).toMatchObject({
    principal: { user: "alice", level: "admin" },
    access: "admin",
  });
  await h.api("runtime", RT, "share", "bob", "write");
  expect((await memberOf("bob")).value).toMatchObject({
    principal: { user: "bob", level: "write" },
    access: "write",
  });
  // demoted: the new level, at once
  await h.api("runtime", RT, "share", "bob", "read");
  expect((await memberOf("bob")).value).toMatchObject({ principal: { level: "read" } });
  // taken back: not a member
  await h.api("runtime", RT, "share", "bob", null);
  const gone = await memberOf("bob");
  expect(gone.error).toMatch(/not a member/);
  expect((await memberOf("mallory")).error).toMatch(/not a member/);
});

test("a team's grant counts, by the teams the member's latest token named", async () => {
  const { h, secret, call, memberOf } = await setUp();
  await h.api("runtime", RT, "share", "acme", "write");
  // carol has not called yet: the runtime knows none of her teams
  expect((await memberOf("carol")).error).toMatch(/not a member/);
  const carol = issueToken(secret, "carol", { teams: ["acme"] });
  expect((await call(carol, "describe", [])).status).toBe(200);
  expect((await memberOf("carol")).value).toMatchObject({
    principal: { user: "carol", teams: ["acme"], level: "write" },
  });
  // the team's grant raised: carol's with it
  await h.api("runtime", RT, "share", "acme", "admin");
  expect((await memberOf("carol")).value).toMatchObject({ principal: { level: "admin" } });
  // kept with the runtime: after a sleep, before carol calls again, her teams still count
  h.sleep();
  expect((await memberOf("carol")).value).toMatchObject({
    principal: { teams: ["acme"], level: "admin" },
  });
});

test("a member's path rules, for URIs of any scheme a fragment names", async () => {
  const { h, memberOf } = await setUp();
  await h.api("runtime", RT, "share", "bob", "write");
  await h.api("runtime", RT, "setRules", [
    { path: "fsm-example://a", mode: "read", user: "bob" },
    { path: "fsm-example://secret", mode: "hidden" },
  ]);
  expect((await memberOf("bob", "fsm-example://a/b")).value).toMatchObject({ access: "read" });
  expect((await memberOf("bob", "fsm-example://c")).value).toMatchObject({ access: "write" });
  expect((await memberOf("bob", "fsm-example://secret/x")).value).toMatchObject({
    access: "hidden",
  });
  expect((await memberOf("alice", "fsm-example://a/b")).value).toMatchObject({ access: "admin" });
});
