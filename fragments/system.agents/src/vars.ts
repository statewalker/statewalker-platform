// What the harness's classes and its fetch are told beside the Worker's env
// (statewalker/statewalker-root#940): where their bindings are (the fragment's own, under its
// prefix), and that their telemetry is off. No import of the harness here: the server half reads it.
import { objectBindingOf } from "@statewalker/core.sdk";
import { ID } from "./api.js";

/** The prefix of the harness's bindings in the Worker's env: `OBJECT__SYSTEM_AGENTS__`. */
export const BINDING_PREFIX = objectBindingOf(ID, "");

export const HARNESS_VARS = { BINDING_PREFIX, TELEMETRY: "off" } as const;

/** The harness's env for a call from the fragment's instance: its namespaces (`ctx.objects`, by
 * local name) under the prefix, and the vars. */
export const harnessEnv = (
  objects: Readonly<Record<string, unknown>>,
): Record<string, unknown> => ({
  ...Object.fromEntries(
    Object.entries(objects).map(([name, ns]) => [`${BINDING_PREFIX}${name}`, ns]),
  ),
  ...HARNESS_VARS,
});

/** The harness's secret holding the owner's key. */
export const SECRET = "SYSTEM_AGENTS_MODEL_KEY";
