// Signing in with a person's key on workerd, whose WebCrypto checks the signature, and whose
// profile keeps the name across a restart (statewalker/statewalker-platform#242).

import { join } from "node:path";
import { proofOf } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite } from "@statewalker/core.sdk/access/tokens";
import { generatePersonKey, type PersonKey } from "@statewalker/httpeers-person";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type WorkerdRun, workerdRun } from "./fixtures/workerd-run.js";

let w: WorkerdRun;
beforeAll(async () => {
  w = await workerdRun("sign-in", join(import.meta.dirname, "fixtures", "entry-keyed.ts"));
  await w.start();
}, 120_000);
afterAll(() => w?.stop());

const post = (path: string, body: object) =>
  fetch(`${w.base}${path}`, { method: "POST", body: JSON.stringify(body) });

async function signIn(key: PersonKey, name: string, invite?: string) {
  const { challenge } = (await (await post("/auth/challenge", {})).json()) as { challenge: string };
  const signature = await proofOf(key, {
    purpose: invite ? "enroll" : "sign-in",
    host: new URL(w.base).host,
    subject: invite ?? name,
    challenge,
  });
  const proof = { person: key.id, challenge, signature };
  return invite
    ? post("/auth/enroll", { invite, ...proof })
    : post("/auth/sign-in", { name, ...proof });
}

it("a key takes a name by an invite, and opens it after a restart; another does not", async () => {
  const key = await generatePersonKey();
  expect((await signIn(key, "ann", issueInvite(w.secretKey, "ann"))).status).toBe(200);
  await w.stop();
  await w.start();
  const signed = await signIn(key, "ann");
  expect(signed.status).toBe(200);
  expect(await signed.json()).toMatchObject({ name: "ann", token: expect.any(String) });
  expect((await signIn(await generatePersonKey(), "ann")).status).toBe(401);
}, 60_000);
