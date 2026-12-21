// The guards of the amended declaration API (ADR fragment-declaration-api, amendment of
// 2026-12-21; statewalker/statewalker-root#1018, step 4 of the migration path in research #1015's
// note 07): checked for every fragment in MIGRATED, which the tightening tickets
// (statewalker/statewalker-root#1019–#1023) grow until it holds every fragment; then #1014 drops
// the list and checks them all.
//
// - its keys come from `declare(ID)`: no `${ID}/…` literal in src/api.ts;
// - its version is its package's: no `version:` in `defineFragment`;
// - its runtime half never imports its server part as a value (`import type` only);
// - its built `dist/api.d.ts` names no schema library and types no token as `any`.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FRAGMENTS, offences } from "./declaration-guards-support.js";

/** The fragments on the amended forms: one per line, in name order (the tightening tickets
 * statewalker/statewalker-root#1019–#1023 add theirs in parallel). */
// biome-ignore format: one entry per line, so parallel additions merge
const MIGRATED = [
  "org.statewalker.build",
  "org.statewalker.build-astro",
  "org.statewalker.build-bundle",
  "org.statewalker.build-modules",
  "org.statewalker.build-notebooks",
  "org.statewalker.doc-versions",
  "org.statewalker.file-sync",
  "org.statewalker.git",
  "org.statewalker.hello",
  "org.statewalker.image",
  "org.statewalker.javascript",
  "org.statewalker.markdown",
  "org.statewalker.pdf",
  "org.statewalker.portable-text",
  "org.statewalker.preview",
  "org.statewalker.search",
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

  test("they catch a fragment not yet migrated", () => {
    // notes still writes `${ID}/` keys and a version (statewalker/statewalker-root#1023)
    expect(MIGRATED).not.toContain("org.statewalker.notes");
    expect(offences("org.statewalker.notes").length).toBeGreaterThan(0);
  });
});
