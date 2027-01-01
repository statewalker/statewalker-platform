// Whether a model answers, for the fragments that need one: what is missing, what changes it, and
// the failure of a command that can't start without one.

import { type Ctx, changeWhen, SettingChanged } from "@statewalker/core.sdk";
import { GetMissingModel, ID, KeyChanged, type MissingModel } from "./api.js";

/** What is missing for a model to answer here, for `ctx`'s caller, or for `user` where the runtime
 * asks; undefined when one answers. Ask it before the work starts, and before anything is typed for
 * nothing. */
export async function missingModel(ctx: Ctx, user?: string): Promise<MissingModel | undefined> {
  if (!ctx.workspace.registry.command(GetMissingModel.id)) return undefined;
  return (await ctx.runtime.run(GetMissingModel, user ? { user } : {})).missing;
}

/** What changes what is missing: a view that shows it listens to these (`on`). */
export const modelMoves = () => [
  KeyChanged,
  changeWhen(SettingChanged, ({ key: changed }) => changed.startsWith(`${ID}/`)),
];

/** The data of a command's `NoModel`, once its model said it is not ready. */
export const noModel = async (ctx: Ctx): Promise<MissingModel> =>
  (await missingModel(ctx)) ?? { why: "No model answers here now" };
