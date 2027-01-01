// The model's key as the owner gives it (statewalker-platform#919): the row below the model's
// settings, which says whether there is one, and the dialog that asks for it. The key itself goes to
// the owner's vault, and nothing shows it again.

import { type Ctx, Vault, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { type DialogAnswer, Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import { hasOwnerKey, unavailable } from "./agents.js";
import { ClearProviderKey, KeyChanged, MODEL_KEY_TYPE, SetProviderKey, VAULT_KEY } from "./api.js";

/** The key the person gives in a dialog, until it is one or they cancel. */
async function asked(ctx: Ctx): Promise<string | undefined> {
  if (!ctx.workspace.registry.has(Workbench.id)) throw unavailable("Give the key");
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  const answer: DialogAnswer = await ctx.get(Workbench).ask({
    ...(user ? { answeredBy: user } : {}),
    title: await ctx.t("key.title", "Key of the Agents' Model"),
    message: await ctx.t(
      "key.message",
      "The model's provider gives it to you, on its site. It is kept sealed in your vault: the agents use it, and nobody is shown it, not even you.",
    ),
    inputs: [
      { name: "key", label: await ctx.t("key.label", "Key"), type: "password", required: true },
    ],
    choices: [
      { id: "ok", label: await ctx.t("key.save", "Save Key"), variant: "primary" },
      { id: "cancel", label: await ctx.t("key.cancel", "Cancel") },
    ],
  });
  return answer.choice === "ok" ? String(answer.values.key ?? "").trim() || undefined : undefined;
}

/** Keeps `given`, else the key a dialog asks for; whether one was kept. */
export async function setKey(ctx: Ctx, given: string | undefined): Promise<{ ok: boolean }> {
  const key = given?.trim() || (await asked(ctx));
  if (!key) return { ok: false };
  await ctx.get(Vault).put(VAULT_KEY, key, { caller: ctx.caller });
  ctx.workspace.publish(KeyChanged, {});
  return { ok: true };
}

export async function clearKey(
  ctx: Ctx,
  { confirm = true }: { confirm?: boolean },
): Promise<{ ok: boolean }> {
  if (
    confirm &&
    !(await confirmed(ctx, {
      title: await ctx.t("key.forget.title", "Forget the key of the agents' model?"),
      message: await ctx.t(
        "key.forget.message",
        "The agents stop answering until you give another key. This one can't be read back: this cannot be undone.",
      ),
      yes: await ctx.t("key.forget", "Forget Key"),
    }))
  )
    return { ok: false };
  await ctx.get(Vault).remove(VAULT_KEY, { caller: ctx.caller });
  ctx.workspace.publish(KeyChanged, {});
  return { ok: true };
}

export const keyType = viewType({
  type: MODEL_KEY_TYPE,
  title: "Key",
  on: [KeyChanged],
  data: ["name", "state", "set", "forget", "buttons"],
  async load({ data }, ctx) {
    const kept = await hasOwnerKey(ctx.workspace);
    data.name = await ctx.t("key.label", "Key");
    data.state = kept
      ? await ctx.t("key.kept", "Kept in your vault. The agents use it, and nobody is shown it.")
      : await ctx.t("key.missing", "Missing: the agents cannot answer without it.");
    data.set = kept
      ? await ctx.t("key.replace", "Replace Key…")
      : await ctx.t("key.set", "Set Key…");
    data.forget = await ctx.t("key.forget", "Forget Key");
    data.buttons = kept;
  },
  components: ({ data }) => [
    row("root", ["about", "set", ...(data.buttons ? ["forget"] : [])], { align: "center" }),
    column("about", ["name", "state"], { weight: 1 }),
    text("name", bind("/name")),
    text("state", bind("/state"), "caption"),
    ...act("set", bind("/set"), "set"),
    ...(data.buttons ? act("forget", bind("/forget"), "forget") : []),
  ],
  actions: {
    async set({ ctx }) {
      await ctx.runtime.run(SetProviderKey, {});
    },
    async forget({ ctx }) {
      await ctx.runtime.run(ClearProviderKey, {});
    },
  },
});
