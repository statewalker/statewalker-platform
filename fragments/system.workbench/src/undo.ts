// Undo after a removal, in one wording and one place: what a fragment's command removes is told with
// a button that brings it back. And the question before every removal, whether it can come back or not.

import { AgentGate, byAgent, CommandFailure, type Ctx } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { AGENT_ASKED, type DialogAnswer, ID, type NotificationAction, Workbench } from "./api.js";

/** Tells whoever removed something that it is gone (`said`), with a button that brings it back: it
 * runs `undo` with `args`, for as long as the notification stands. The question comes first all the
 * same (`confirmed`). */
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

/** Asks whoever removes something, before it goes: whether they said yes. `message` says what is lost,
 * `undo` that the notice after it offers Undo, and `yes` what the button does ("Forget Key"). In band
 * when the call's client answers that way, else in a dialog for them alone. Fails `nobody-to-ask`
 * where no page can show it: a command that agents may run declares that error, and each takes
 * `confirm: false` for a caller who asked already. */
export async function confirmed(
  ctx: Ctx,
  question: { title: string; message?: string; undo?: boolean; yes: string },
): Promise<boolean> {
  const { title, yes } = question;
  const { workspace } = ctx;
  const t = await workspace.require(L10n).translator(ID);
  const message = [
    question.message,
    question.undo && t("question.undo", "You can undo it from the notification that follows."),
  ]
    .filter(Boolean)
    .join("\n\n");
  if (ctx.ask) return (await ctx.ask({ title, message })).accepted;
  const nobody = () =>
    new CommandFailure(ID, {
      code: "nobody-to-ask",
      message: `No page to ask "${title}"`,
      data: {},
    });
  if (!workspace.registry.has(Workbench.id)) throw nobody();
  const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
  const answer: DialogAnswer = await workspace
    .require(Workbench)
    .ask({
      ...(user && { answeredBy: user }),
      title,
      message,
      choices: [
        { id: "yes", label: yes, variant: "destructive" },
        { id: "cancel", label: t("page.dialog.cancel", "Cancel") },
      ],
    })
    .catch((e: unknown) => {
      throw String((e as Error)?.message).startsWith("unavailable") ? nobody() : e;
    });
  return answer.choice === "yes";
}

/** Asks before an agent's call destroys something that a person's own call doesn't ask about, or that
 * its view asked about already. Says nothing where a policy asks about agents' calls (`AgentGate`).
 * Fails `declined` after a no, or `nobody-to-ask`: the command declares `AGENT_ASKED`. */
export async function agentMay(
  ctx: Ctx,
  question: () => Promise<{ title: string; message?: string; yes: string }>,
): Promise<void> {
  if (!byAgent(ctx) || ctx.workspace.registry.has(AgentGate.id)) return;
  if (await confirmed(ctx, await question())) return;
  const message = AGENT_ASKED.declined.description as string;
  throw new CommandFailure(ID, { code: "declined", message, data: {} });
}
