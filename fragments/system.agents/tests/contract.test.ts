// The agents fragment's contract as a package (ADR fragment-declaration-api): every command it
// names is under its id and declares its title, its output and descriptions; an empty key is
// refused before the vault is reached; its tokens are plain data.

import { fileURLToPath } from "node:url";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { contractProblems } from "@statewalker/core.sdk";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const agents = await fragmentPackage(new URL("..", import.meta.url));

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1004)", () => {
  expect(agents.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
  for (const c of [
    api.GetAgentsStatus,
    api.SetProviderKey,
    api.ClearProviderKey,
    api.GetModelUsage,
    api.ShowModelUsage,
  ])
    expect(c.id.startsWith(`${api.ID}/`)).toBe(true);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value === "object") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("an empty or overlong key is refused as invalid input; the status needs no key", async () => {
  const app = await testApplication([agents], { owner: "alice" });
  for (const key of ["", "  ", "k".repeat(api.MAX_KEY + 1)])
    await expect(app.run(api.SetProviderKey, { key })).rejects.toMatchObject({
      code: "invalid-input",
    });
  // plain Node binds none of the harness's classes: unavailable, not configured
  expect(await app.run(api.GetAgentsStatus)).toMatchObject({
    available: false,
    configured: false,
  });
}, 60_000);

test("the runtime half carries no model client", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/index.ts", import.meta.url)),
    external: (id) => /^@statewalker\/core\.|^@statewalker\/system\.[^/]+\/api$|^node:/.test(id),
    logLevel: "silent",
  });
  const { output } = await bundle.generate({ format: "esm" });
  await bundle.close();
  const modules = output.flatMap((o) =>
    o.type === "chunk"
      ? Object.entries(o.modules).flatMap(([id, m]) => (m.renderedLength ? [id] : []))
      : [],
  );
  expect(modules.length).toBeGreaterThan(3);
  expect(modules.filter((id) => /ai-environment|pi-ai|openai|anthropic/.test(id))).toEqual([]);
});
