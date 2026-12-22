// @vitest-environment node
// The vault's client half: a value sealed with a new vault unseals with its password and not with
// another, and the page's agent creates the vault on its first seal and asks the password once.
import { expect, test } from "vitest";
import { createVault, seal, unlockVault, unseal, vaultAgent } from "../../src/vault/vault.js";

test("a sealed value unseals with the vault's password, not with another", async () => {
  const { header, key } = await createVault("open sesame");
  const sealed = await seal(key, { secret: "s3-key" });
  expect(await unseal(await unlockVault(header, "open sesame"), sealed)).toEqual({
    secret: "s3-key",
  });
  await expect(unlockVault(header, "wrong")).rejects.toThrow();
});

test("the agent creates the vault on the first seal, then unseals without asking again", async () => {
  const asked: boolean[] = [];
  const agent = vaultAgent(async ({ create }) => {
    asked.push(create);
    return "pw";
  });
  const first = await agent.answer({ op: "seal", value: 42 });
  if (!("sealed" in first) || !first.header) throw new Error("expected a new vault's header");
  const back = await agent.answer({ op: "unseal", header: first.header, sealed: first.sealed });
  expect(back).toEqual({ value: 42 });
  expect(asked).toEqual([true]);
  agent.lock();
  expect(agent.unlocked).toBe(false);
});
