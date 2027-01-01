// Undo after a removal, in one wording and one place: what a fragment's command removes is told with
// a button that brings it back, instead of a question before.

import type { Ctx } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, type NotificationAction, Workbench } from "./api.js";

/** Tells whoever removed something that it is gone (`said`), with a button that brings it back: it
 * runs `undo` with `args`, for as long as the notification stands. What is removed so asks nothing
 * first; what can't be brought back asks instead (`ask`), and says so. */
export async function offerUndo(
  ctx: Ctx,
  said: string,
  undo: { id: string },
  args: Record<string, unknown>,
  /** Buttons after it. */
  others: readonly NotificationAction[] = [],
): Promise<void> {
  const { workspace } = ctx;
  if (!workspace.registry.has(Workbench.id)) return;
  const t = await workspace.require(L10n).translator(ID);
  // theirs alone: others may not know what it was
  const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
  workspace.require(Workbench).notify("info", said, {
    ...(user && { user }),
    actions: [{ label: t("notice.undo", "Undo"), command: undo.id, args }, ...others],
  });
}
