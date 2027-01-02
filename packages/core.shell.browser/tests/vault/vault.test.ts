// @vitest-environment node
// The vault's client half: a value sealed with a new vault unseals with its password and not with
// another, and the page's agent creates the vault on its first seal and asks the password once.
import { expect, test } from "vitest";
import {
  createVault,
  pageVault,
  seal,
  unlockVault,
  unseal,
  vaultAgent,
  vaultPrompts,
} from "../../src/vault/vault.js";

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

test("a person is asked again after a wrong password, told for whose key, until they cancel (#919)", async () => {
  const made = await vaultAgent(async () => "right").answer({ op: "seal", value: 1 });
  if (!("sealed" in made) || !made.header) throw new Error("expected a new vault's header");
  const { header, sealed } = made;
  const answers: (string | undefined)[] = ["wrong", "right"];
  const asked: unknown[] = [];
  const agent = vaultAgent(
    async (ask) => {
      asked.push(ask);
      const answer = answers.shift();
      if (!answer) throw new Error("The vault stays locked");
      return answer;
    },
    { again: true },
  );
  expect(await agent.answer({ op: "unseal", header, sealed, by: "Agents" })).toEqual({ value: 1 });
  const ask = { create: false, passkey: false, by: "Agents" };
  expect(asked).toEqual([ask, { ...ask, wrong: "password" }]);
  agent.lock();
  answers.push("wrong");
  await expect(agent.answer({ op: "unseal", header, sealed })).rejects.toThrow("stays locked");
});

test("a person who closes the question leaves the vault closed, which the runtime says so (#1211)", async () => {
  const asked = pageVault.answer({ op: "seal", value: 1 });
  expect(vaultPrompts.current()?.create).toBe(true);
  vaultPrompts.current()?.answer(undefined);
  await expect(asked).rejects.toMatchObject({ name: "StorageError", reason: "vault" });
});
