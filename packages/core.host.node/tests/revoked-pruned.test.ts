// The runtime's revoked list keeps an id only while the token it revokes could still be valid
// (#304): each id is kept with its token's expiry (the first block's), and the expired ones are
// dropped on the next revoke, so grant changes do not grow the list forever.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { type Application, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const f = defineFragment({ id: "org.example.f", version: "1.0.0" });
const app: Application = { id: "org.example.app.f", version: "1.0.0", fragments: [f.id] };
const RT = "alice/rt";

afterEach(() => vi.useRealTimers());

test("revoked ids of expired tokens are pruned on the next revoke", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  const h = localHost(newCatalog([app], [f]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const revoked = async () =>
    ((await h.api("runtime", RT, "describe")) as { revoked?: string[] }).revoked ?? [];
  const session = await h.login("alice");
  // a sandbox's grant changes: each narrowed token revoked in turn
  for (let i = 0; i < 5; i++)
    await h.api("runtime", RT, "revoke", attenuate(session, `check if operation("read");`));
  expect(await revoked()).toHaveLength(5);
  // the session, and every token narrowed from it, expires within the hour
  vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
  const later = await h.login("alice");
  await h.api("runtime", RT, "revoke", attenuate(later, `check if operation("read");`));
  expect(await revoked()).toHaveLength(1);
  // a revoked token still in its lifetime stays revoked
  const narrowed = attenuate(later, `check if operation("write");`);
  await h.api("runtime", RT, "revoke", narrowed);
  expect(await revoked()).toHaveLength(2);
});
