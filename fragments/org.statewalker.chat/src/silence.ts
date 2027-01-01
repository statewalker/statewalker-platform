// Why nobody would answer a message in a chat, in the words of who asks.

import type { Ctx } from "@statewalker/core.sdk";
import { GetAgentsStatus } from "@statewalker/system.agents/api";
import { ShowSettings } from "@statewalker/system.workbench/api";

/** Why nobody would answer a message here, said before one is sent: this host runs no agents, or
 * no model is chosen yet (`settings`: they say which). "" when an agent answers. */
export async function silenceOf(
  ctx: Ctx,
  user: string,
): Promise<{ why: string; settings: boolean; set?: string }> {
  const { registry } = ctx.workspace;
  if (!registry.command(GetAgentsStatus.id)) return { why: "", settings: false };
  const { available, configured, needs } = await ctx.runtime.run(GetAgentsStatus, {});
  if (!available)
    return {
      why: await ctx.t("session.noAgents", "No agent answers here: this server does not run them."),
      settings: false,
    };
  if (configured) return { why: "", settings: false };
  // the model is the owner's: only an owner is offered the settings
  if (user && levelOf(ctx, user) !== "admin")
    return {
      why: await ctx.t("session.ownerSets", "No agent answers yet: the owner has to set it up."),
      settings: false,
    };
  const key = needs === "key";
  return {
    why: key
      ? await ctx.t("session.noKey", "No agent answers yet: the key of the model is missing.")
      : await ctx.t("session.noModel", "No agent answers yet: no model is chosen."),
    settings: !!registry.command(ShowSettings.id),
    ...(key ? { set: await ctx.t("session.setKey", "Set the key") } : {}),
  };
}

const levelOf = (ctx: Ctx, user: string) => {
  try {
    return ctx.runtime.member(user).level;
  } catch {
    return undefined;
  }
};
