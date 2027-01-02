// What the harness's classes and its fetch are told beside the Worker's env
// (statewalker/statewalker-root#940): where their bindings are (the fragment's own, under its
// prefix), that their telemetry is off, and the platform's own mode. No import of the harness here: the server half reads it.
import { objectBindingOf } from "@statewalker/core.sdk";
import { DRAFT_MODE, ID } from "./api.js";

/** The prefix of the harness's bindings in the Worker's env: `OBJECT__SYSTEM_AGENTS__`. */
export const BINDING_PREFIX = objectBindingOf(ID, "");

/** The platform's own mode beside the harness's. */
const MODES = JSON.stringify({
  // `default`'s rules (a mode's own list takes their place) and every change of files
  [DRAFT_MODE]: {
    rules: {
      allow: [
        ...["files.read", "files.list", "comments.read", "db.read", "tools.read"],
        "memory.write",
        ...["files.write", "files.delete"],
      ],
    },
    askReason: "under Review only file changes wait in the draft; anything else asks",
  },
});

export const HARNESS_VARS = { BINDING_PREFIX, TELEMETRY: "off", MODES } as const;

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

/** What the name of a conversation begins with where its session held to chosen files is kept. */
export const HELD = "held:";

/** The harness's secret holding the owner's key. */
export const SECRET = "SYSTEM_AGENTS_MODEL_KEY";
