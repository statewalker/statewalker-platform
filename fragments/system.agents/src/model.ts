// One-shot requests of the owner's model (statewalker/statewalker-root#944): the `Model` adapter a
// fragment running its own loop steps (the wiki's ask, fsm-process's agent states). The runtime half
// reads the owner's provider, endpoint and models from their own settings and their key from their
// vault, and gives them to the fragment's server part for the one request (gateway.ts). No harness
// session and none of its tools: the fragment's tools go to the model as tool definitions, and the
// fragment runs what the model calls.

import type { Workspace } from "@statewalker/core.sdk";
import { hasOwnerKey, ownerKey, ownerModel } from "./agents.js";
import type { ModelApi } from "./api.js";
import type { HarnessApi } from "./server.js";

/** The `Model` adapter of `workspace`, its requests made by the fragment's `server` part. */
export function model(workspace: Workspace, server: Pick<HarnessApi, "step">): ModelApi {
  return {
    async ready() {
      return !!(await ownerModel(workspace)) && (await hasOwnerKey(workspace));
    },

    async step(step, options) {
      const chosen = await ownerModel(workspace);
      if (!chosen) throw new Error("The owner has not chosen a model provider");
      const key = await ownerKey(workspace);
      if (!key) throw new Error("The owner has not set the model provider's key");
      const { api, endpoint, host } = chosen;
      const model = options?.use === "fast" ? chosen.fast : chosen.model;
      const { maxTokens } = options ?? {};
      const user = options?.caller ?? "";
      return server.step(
        { api, endpoint, host, model, key, user, ...(maxTokens ? { maxTokens } : {}) },
        step,
      );
    },
  };
}
