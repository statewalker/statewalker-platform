// The fragment's contract as a package: its id is its api's ID; it contributes one builder of
// that id, which the build fragment runs, the nature of a web page, and the guide for agents.

import { fileURLToPath } from "node:url";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { declaredContributions } from "@statewalker/core.sdk";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { Builder, ProjectTemplate } from "@statewalker/fragment.build/api";
import { Nature } from "@statewalker/system.files/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { ID, ReadGuide, State } from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.build-notebooks, its api's ID", () => {
  expect(ID).toBe("org.statewalker.build-notebooks");
  expect(fragment.id).toBe(ID);
});

test("it contributes its builder, its templates, its help, its guide and its nature, keeping its state in its instance", () => {
  const ids = (declaredContributions(runtimeHalf) ?? []).map((c) => (c as { id?: string }).id);
  // its own adapter first: its instance, as the runtime (ADR fragment-declaration-api)
  expect(ids).toEqual([
    State.id,
    Builder.id,
    ProjectTemplate.id,
    ProjectTemplate.id,
    HelpSource.id,
    ReadGuide.id,
    AgentPlugin.id,
    Nature.id,
  ]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["rpc", "page", "module", "fetched"]);
});

// the amended declaration API (statewalker/statewalker-root#1022): what it builds and what it
// detects are data on their providers, read with no link, nothing created and nothing run
test("its builder's and its nature's facts are data, read with nothing created", () => {
  const facts = Object.fromEntries(
    (declaredContributions(runtimeHalf) ?? []).map((c) => [
      (c as { id?: string }).id,
      (c as { facts?: unknown }).facts,
    ]),
  );
  expect(facts[Builder.id]).toEqual({ id: ID, title: "Notebooks", version: "7" });
  expect(facts[Nature.id]).toEqual({
    id: ID,
    title: "Notebooks",
    fragments: ["org.statewalker.build", ID],
  });
});

test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(fragment.version).toBe("0.0.0");
});

test("the runtime half carries no compiler", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/index.ts", import.meta.url)),
    external: (id) => /^@statewalker\/core\.|^@statewalker\/fragment\.[^/]+\/api$|^node:/.test(id),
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
  expect(modules.filter((id) => /notebook-build|linkedom|sucrase|acorn/.test(id))).toEqual([]);
});
