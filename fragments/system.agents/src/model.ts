// One-shot requests of the owner's model (statewalker/statewalker-root#944): the `Model` adapter a
// fragment running its own loop steps (the wiki's ask, fsm-process's agent states). The runtime half
// reads the owner's provider, endpoint and models from their own settings and their key from their
// vault, and gives them to the fragment's server part for the one request (gateway.ts). No harness
// session and none of its tools: the fragment's tools go to the model as tool definitions, and the
// fragment runs what the model calls.

import type { Workspace } from "@statewalker/core.sdk";
import { hasOwnerKey, monthlyLimit, ownerKey, ownerModel } from "./agents.js";
import type { ModelApi, UsageApi } from "./api.js";
import { monthNow, tokensOf } from "./ledger.js";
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
        options?.for ?? "",
        await monthlyLimit(workspace),
      );
    },
  };
}

/** The `Usage` adapter: what the server part recorded, beside the owner's limit. */
export function usage(workspace: Workspace, server: Pick<HarnessApi, "used">): UsageApi {
  return {
    async month(month = monthNow()) {
      const lines = await server.used(month);
      let limit: number | undefined;
      let problem: string | undefined;
      try {
        limit = await monthlyLimit(workspace);
      } catch (e) {
        problem = (e as Error).message;
      }
      return {
        month,
        tokens: lines.reduce((sum, l) => sum + tokensOf(l), 0),
        ...(limit ? { limit } : {}),
        ...(problem ? { problem } : {}),
        lines,
      };
    },
  };
}
