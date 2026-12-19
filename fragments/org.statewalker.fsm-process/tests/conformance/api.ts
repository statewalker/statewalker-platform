// The conformance test fragment's contract (statewalker/statewalker-root#790): its id and its two
// commands, which run the engine's conformance scenarios in its instance.

import { commandToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.fsm-process.conformance";

/** A scenario of the suite: its name and whether it also runs in the replay-everything mode. */
export interface ScenarioInfo {
  name: string;
  replay: boolean;
}

/** The suite's scenarios, as the instance has them. */
export const ListScenarios = commandToken<Record<string, never>, ScenarioInfo[]>(
  `${ID}/scenarios`,
  { access: "read", input: { type: "object", properties: {}, additionalProperties: false } },
);

/** What a scenario that passed answers: its name, its mode and how long it ran (ms). */
export interface ScenarioRun {
  scenario: string;
  replay: boolean;
  ms: number;
}

/** Runs one scenario in the instance (with `replay`, in the replay-everything mode), its build's
 * bundler the HTTP bundler at `bundler`; throws the scenario's error when it fails. */
export const RunScenario = commandToken<
  { scenario: string; replay?: boolean; bundler: string },
  ScenarioRun
>(`${ID}/run`, {
  access: "admin",
  input: {
    type: "object",
    properties: {
      scenario: { type: "string", description: "The scenario's name" },
      replay: { type: "boolean", description: "In the replay-everything mode" },
      bundler: { type: "string", description: "The URL of the HTTP bundler (bundler.ts)" },
    },
    required: ["scenario", "bundler"],
    additionalProperties: false,
  },
});
