// The guards of the amended declaration API (ADR fragment-declaration-api, amendment of
// 2026-12-21; statewalker/statewalker-root#1018, step 4 of the migration path in research #1015's
// note 07): checked for every fragment in MIGRATED, which the tightening tickets
// (statewalker/statewalker-root#1019–#1023) grow until it holds every fragment; then #1014 drops
// the list and checks them all.
//
// - its keys come from `declare(ID)`: no `${ID}/…` literal in src/api.ts;
// - its version is its package's: no `version:` in `defineFragment`;
// - its runtime half never imports its server part as a value (`import type` only);
// - its built `dist/api.d.ts` names no schema library and types no token as `any`;
// - it names no Workflow by its name, only by its value (`jobs.start(Flow, …)`,
//   `workflowOf(ctx, Flow)`), and its contract test records the names its server part declares
//   (statewalker/statewalker-root#1026);
// - its server part keeps its data in its declared `state`, never the raw kv (typed stored state,
//   statewalker/statewalker-root#1027: checked for the fragments in ON_STATE until the last of
//   its pull requests removes `kv` from the server context and checks them all).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FRAGMENTS, offences, rawKvUses } from "./declaration-guards-support.js";

/** The fragments on the amended forms: one per line, in name order (the tightening tickets
 * statewalker/statewalker-root#1019–#1023 add theirs in parallel). */
// biome-ignore format: one entry per line, so parallel additions merge
const MIGRATED = [
  "org.statewalker.assistant",
  "org.statewalker.build",
  "org.statewalker.build-astro",
  "org.statewalker.build-bundle",
  "org.statewalker.build-modules",
  "org.statewalker.build-notebooks",
  "org.statewalker.chat",
  "org.statewalker.doc-versions",
  "org.statewalker.file-sync",
  "org.statewalker.fsm-process",
  "org.statewalker.git",
  "org.statewalker.hello",
  "org.statewalker.image",
  "org.statewalker.javascript",
  "org.statewalker.markdown",
  "org.statewalker.notes",
  "org.statewalker.notes-export",
  "org.statewalker.pdf",
  "org.statewalker.peershare",
  "org.statewalker.planner",
  "org.statewalker.portable-text",
  "org.statewalker.preview",
  "org.statewalker.sandbox",
  "org.statewalker.search",
  "org.statewalker.tally",
  "org.statewalker.todos",
  "org.statewalker.typescript",
  "org.statewalker.wiki",
  "system.agents",
  "system.explorer",
  "system.files",
  "system.jobs",
  "system.l10n",
  "system.peers",
  "system.s3",
  "system.workbench",
];

describe("the amended declaration API's guards", () => {
  for (const name of MIGRATED)
    test(`${name} keeps them`, () => {
      expect(existsSync(join(FRAGMENTS, name, "dist", "api.d.ts"))).toBe(true);
      expect(offences(name)).toEqual([]);
    });

  // a fragment not yet migrated, while there is one (statewalker/statewalker-root#1014 then checks them all)
  const unmigrated = readdirSync(FRAGMENTS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !MIGRATED.includes(e.name))
    .map((e) => e.name)
    .find((name) => offences(name).length > 0);
  test.skipIf(!unmigrated)(`they catch a fragment not yet migrated (${unmigrated})`, () => {
    expect(offences(unmigrated as string).length).toBeGreaterThan(0);
  });
});

/** The fragments on typed stored state (statewalker/statewalker-root#1027), one per line. */
// biome-ignore format: one entry per line, so parallel additions merge
const ON_STATE = [
  "org.statewalker.assistant",
  "org.statewalker.build",
  "org.statewalker.chat",
  "org.statewalker.file-sync",
  "org.statewalker.hello",
  "org.statewalker.markdown",
  "org.statewalker.notes",
  "org.statewalker.notes-export",
  "org.statewalker.peershare",
  "org.statewalker.sandbox",
  "org.statewalker.search",
  "org.statewalker.tally",
  "org.statewalker.todos",
  "org.statewalker.wiki",
  "system.agents",
  "system.peers",
];

describe("typed stored state's guard", () => {
  for (const name of ON_STATE)
    test(`${name} reaches no raw kv`, () => {
      expect(rawKvUses(name)).toEqual([]);
    });

  // a fragment still on the raw kv, while there is one: the guard sees it
  const onKv = readdirSync(FRAGMENTS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !ON_STATE.includes(e.name))
    .map((e) => e.name)
    .find((name) => rawKvUses(name).length > 0);
  test.skipIf(!onKv)(`it catches a fragment still on the raw kv (${onKv})`, () => {
    expect(rawKvUses(onKv as string).length).toBeGreaterThan(0);
  });
});
