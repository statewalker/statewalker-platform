// What is missing for a model to answer, in one place and in one wording: every feature that needs
// the model shows this text and this button (`missingModel` of no-model.ts), instead of its own.

import { type Ctx, command } from "@statewalker/core.sdk";
import { ShowSettings } from "@statewalker/system.workbench/api";
import { Agents, GetMissingModel, type MissingModel, MODEL_SETTINGS } from "./api.js";

/** Whether the one who is told may choose the model: the caller, or `user` where there is none. */
function owns(ctx: Ctx, user: string | undefined): boolean {
  if (ctx.caller) return ctx.runtime.principal({ caller: ctx.caller }).level === "admin";
  if (!user) return true;
  try {
    return ctx.runtime.member(user).level === "admin";
  } catch {
    return false;
  }
}

async function missing(ctx: Ctx, user: string | undefined): Promise<MissingModel | undefined> {
  const { available, needs } = await ctx.get(Agents).status();
  if (!available)
    return {
      why: await ctx.t("missing.agents", "No model answers here: this server does not run agents."),
    };
  if (!needs) return undefined;
  if (!owns(ctx, user))
    return {
      why: await ctx.t("missing.owner", "No model answers here yet: the owner has to set it up."),
    };
  const key = needs === "key";
  const label = key
    ? await ctx.t("missing.setKey", "Set the key")
    : await ctx.t("missing.choose", "Choose a model");
  return {
    why: key
      ? await ctx.t(
          "missing.key",
          "No model answers here yet: its key is missing. You set it, for everyone here.",
        )
      : await ctx.t(
          "missing.model",
          "No model answers here yet: none is chosen. You choose it, for everyone here.",
        ),
    ...(ctx.workspace.registry.command(ShowSettings.id) && {
      actions: [{ label, command: ShowSettings.id, args: { group: MODEL_SETTINGS } }],
    }),
  };
}

export const missingCommand = () =>
  command(GetMissingModel, async (ctx, { user }) => {
    const found = await missing(ctx, user);
    return found ? { missing: found } : {};
  });
