// The fragment's contract as a package: its id is its api's ID, every command it names is under
// that id, and the client half and assets it declares are files of the package.

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  contractProblems,
  declaredContributions,
  type MenuContribution,
} from "@statewalker/core.sdk";
import { reloadsOn, type ViewChange } from "@statewalker/core.sdk/views";
import * as engine from "@statewalker/fsm.process";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { ItsRunChanged } from "../src/debugger.js";
import fragment from "../src/index.js";

const src = new URL("../src/", import.meta.url);

test("the fragment is org.statewalker.fsm-process, its api's ID", () => {
  expect(api.ID).toBe("org.statewalker.fsm-process");
  expect(fragment.id).toBe(api.ID);
});

test("every command the api names is under the fragment's id", () => {
  const keys = Object.values(api)
    .map((v) => v as { kind?: unknown; id?: unknown })
    .filter((v) => typeof v === "object" && v?.kind === "command")
    .map((v) => v.id);
  for (const key of keys) expect(String(key).startsWith(`${api.ID}/`), String(key)).toBe(true);
});

test("every command declares its title, its output and descriptions (statewalker/statewalker-root#1012)", () => {
  expect(contractProblems(api)).toEqual([]);
});

test("its tokens are plain data: api.json is them as JSON", () => {
  for (const [name, value] of Object.entries(api))
    if (typeof value !== "function") expect(JSON.parse(JSON.stringify(value)), name).toEqual(value);
});

test("the runtime half stands alone, its contributions data; the package pairs it with its server part", async () => {
  expect(fragment.server).toBeUndefined();
  expect(fragment.version).toBeUndefined();
  const declared = declaredContributions(fragment);
  expect(declared?.[0]).toMatchObject({ kind: "adapter", id: api.Engine.id });
  const tokens = Object.values(api).filter(
    (v) => typeof v === "object" && (v as { kind?: unknown }).kind === "command",
  );
  expect(declared?.filter((c) => c.kind === "command")).toHaveLength(tokens.length);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(paired.version).toBe(
    JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version,
  );
  expect(Object.keys(paired.server ?? {})).toEqual(
    expect.arrayContaining(["processes", "start", "run", "alarm"]),
  );
});

test("its menu items are as before: Processes, Runs and Debugger in the View menu", () => {
  const menus = (fragment.contributes ?? []).flatMap(
    (c) => (c as { menus?: MenuContribution[] }).menus ?? [],
  );
  expect(menus.map((m) => [m.menu, m.title, m.group, m.icon, m.command, m.key])).toEqual([
    ["view", "Processes", "activity", "workflow", api.ShowProcesses.id, undefined],
    ["view", "Runs", "activity", "history", api.ShowRuns.id, undefined],
    ["view", "Debugger", "activity", "eye", api.ShowDebugger.id, undefined],
  ]);
});

test("every view type reloads on RunsChanged, a debugger panel or a run's debugger for its own run's; the library, the runs and the debugger name their tabs", () => {
  const types = (fragment.contributes ?? []).filter((c) => c.kind === "viewType") as {
    type: string;
    on?: ViewChange[];
    title?: string;
    icon?: string;
  }[];
  expect(types.length).toBeGreaterThan(5);
  // the debugger's panels, and a run's debugger (#483): each for its own run's acts
  const panels = new Set([
    ...api.DEBUGGER_PANEL_NAMES.map((p) => api.debugType(p)),
    api.DEBUG_TYPE,
  ]);
  for (const t of types)
    expect(t.on, t.type).toEqual(
      panels.has(t.type)
        ? [{ change: api.RunsChanged.id, when: ItsRunChanged.when }]
        : [api.RunsChanged.id],
    );
  // a panel of one run: its run's acts and every run's changes; a definition's panel: every act
  const [panel] = types.filter((t) => panels.has(t.type));
  const reloads = (payload: object, params: Record<string, unknown>) =>
    reloadsOn(panel?.on, api.RunsChanged.id, payload, params);
  expect(reloads({ run: "r1" }, { run: "r1" })).toBe(true);
  expect(reloads({ run: "r2" }, { run: "r1" })).toBe(false);
  expect(reloads({}, { run: "r1" })).toBe(true);
  expect(reloads({ run: "r2" }, { process: "review" })).toBe(true);
  const tab = (type: string) => types.find((t) => t.type === type);
  expect(tab(api.LIBRARY_TYPE)).toMatchObject({ title: "Processes", icon: "workflow" });
  expect(tab(api.RUNS_TYPE)).toMatchObject({ title: "Runs", icon: "history" });
  expect(tab(api.TARGETS_TYPE)).toMatchObject({ title: "Debugger", icon: "eye" });
  expect(tab(api.DEBUG_TYPE)).toMatchObject({ title: "Debugger", icon: "eye" });
});

test("its client half and assets are in the package", () => {
  if (fragment.client)
    expect(existsSync(new URL(fragment.client.source, src)), fragment.client.source).toBe(true);
  for (const asset of fragment.assets ?? [])
    expect(existsSync(new URL(`assets/${asset}`, src)), asset).toBe(true);
});

test("the debugger's contract is the engine's: panels, components, fields and actions", () => {
  expect(api.DEBUGGER_PANELS).toEqual(engine.DEBUGGER_PANELS);
  expect(api.DEBUGGER_PANEL_NAMES).toEqual(engine.DEBUGGER_PANEL_NAMES);
  expect(api.DEBUGGER_FIELDS).toEqual(engine.DEBUGGER_FIELDS);
  expect(api.DEBUGGER_ACTIONS).toEqual(engine.DEBUGGER_ACTIONS);
});

test("it holds no API key: no secret setting, no vault, no provider's header (statewalker-root#789)", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  // its settings name no key, token or secret, and their defaults hold none
  for (const [key, value] of Object.entries(fragment.settings ?? {})) {
    expect(key).not.toMatch(/key|token|secret|password|endpoint/i);
    expect(String(value)).toMatch(/^(apps|examples|scripted|model|bell)$/);
  }
  // it requires no vault, and its code reads none, sends no authorization and holds no endpoint:
  // system.agents' Model steps the provider (src/model.ts)
  expect((fragment.requires ?? []).map((t) => t.id)).not.toContain("runtime/vault");
  for (const name of await readdir(src)) {
    if (!name.endsWith(".ts")) continue;
    const code = await readFile(new URL(name, src), "utf8");
    expect(code, name).not.toMatch(/\bVault\b|vaultRef|authorization|Bearer|fetch\(/);
  }
  const pkg = JSON.parse(await readFile(new URL("../package.json", src), "utf8"));
  expect(JSON.stringify(pkg)).not.toMatch(/api[-_]?key|secret|Bearer/i);
});

test("the runtime half carries no engine and no library of processes", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("index.ts", src)),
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
  expect(modules.filter((id) => /fsm\.process|vcs-|library\/(apps|examples)/.test(id))).toEqual([]);
});
