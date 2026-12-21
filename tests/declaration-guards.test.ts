// The guards of the amended declaration API (ADR fragment-declaration-api, amendment of
// 2026-12-21; statewalker/statewalker-root#1018, step 4 of the migration path in research #1015's
// note 07), checked for every fragment since statewalker/statewalker-root#1014 removed the old
// API; and that API's forms, gone from the fragments, the applications and the packages.
//
// - its keys come from `declare(ID)`: no `${ID}/…` literal in src/api.ts;
// - its version is its package's: no `version:` in `defineFragment`;
// - its runtime half never imports its server part as a value (`import type` only);
// - its built `dist/api.d.ts` names no schema library and types no token as `any`;
// - it names no Workflow by its name, only by its value (`jobs.start(Flow, …)`,
//   `workflowOf(ctx, Flow)`), and its contract test records the names its server part declares
//   (statewalker/statewalker-root#1026);
// - its server part keeps its data in its declared `state`, never the raw kv (typed stored state,
//   statewalker/statewalker-root#1027: `kv` is no longer in the server context), checked for
//   every fragment;
// - nothing installs a validator (`installValidator` is gone): every check is the schema's own
//   `~standard.validate` (Standard Schema, statewalker/statewalker-root#1031).

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  FRAGMENTS,
  gatewayTokens,
  installValidatorUses,
  offences,
  rawKvUses,
  removedFormUses,
} from "./declaration-guards-support.js";

/** Every fragment (statewalker/statewalker-root#1014 dropped the list of migrated ones). */
const ALL = readdirSync(FRAGMENTS, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

describe("the amended declaration API's guards", () => {
  for (const name of ALL)
    test(`${name} keeps them`, () => {
      expect(existsSync(join(FRAGMENTS, name, "dist", "api.d.ts"))).toBe(true);
      expect(offences(name)).toEqual([]);
    });
});

describe("the old declaration API is gone (statewalker/statewalker-root#1014)", () => {
  test("no fragment, application or package writes a removed form", () => {
    expect(removedFormUses()).toEqual([]);
  });

  test("the fragments' gateways are found, so the workspace check has tokens to look for", () => {
    expect(gatewayTokens()).toEqual(expect.arrayContaining(["Engine", "Greeter", "Notes"]));
  });
});

describe("typed stored state's guard (statewalker/statewalker-root#1027)", () => {
  // every fragment: `kv` left the server context, so `state` is the only stored state
  for (const name of ALL)
    test(`${name} reaches no raw kv`, () => {
      expect(rawKvUses(name)).toEqual([]);
    });
});

describe("Standard Schema's guard", () => {
  test("no source names installValidator: each schema checks with its own validate", () => {
    expect(installValidatorUses()).toEqual([]);
  });
});
