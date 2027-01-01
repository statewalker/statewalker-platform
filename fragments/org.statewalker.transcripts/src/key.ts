// The key of the speech service, as the owner gives it: the row below its settings, which says where
// recordings go and whether there is a key, and the dialog that asks for it. The key goes to the
// owner's vault, and nothing shows it again.

import { type Ctx, command, Vault, viewType } from "@statewalker/core.sdk";
import { act, bind, column, row, text } from "@statewalker/core.sdk/a2ui";
import { Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  ForgetServiceKey,
  SERVICE,
  SERVICE_KEY_TYPE,
  ServiceKeyChanged,
  SetServiceKey,
} from "./api.js";
import { hostOf, keyFor, keysOf, own, searches, serviceOf } from "./way.js";

/** The key the person gives in a dialog; none when they cancel. */
async function asked(ctx: Ctx): Promise<string | undefined> {
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  const { choice, values } = await ctx.get(Workbench).ask({
    ...(user ? { answeredBy: user } : {}),
    title: await ctx.t("key.title", "Key of the Speech Service"),
    message: await ctx.t(
      "key.message",
      "The service gives it to you, on its site. It is kept sealed in your vault: it is sent to the service alone, and nobody is shown it, not even you.",
    ),
    inputs: [
      { name: "key", label: await ctx.t("key.label", "Key"), type: "password", required: true },
    ],
    choices: [
      { id: "ok", label: await ctx.t("key.save", "Save Key"), variant: "primary" },
      { id: "cancel", label: await ctx.t("cancel", "Cancel") },
    ],
  });
  return choice === "ok" ? String(values.key ?? "").trim() || undefined : undefined;
}

const setKey = command(SetServiceKey, async (ctx, { key: given }) => {
  const { workspace: ws } = ctx;
  const service = await serviceOf(ws);
  if (!service) {
    ctx
      .get(Workbench)
      .notify("warning", await ctx.t("key.no-service", "Choose the speech service first"));
    return { ok: false };
  }
  // what is pasted may hold breaks of lines, and no key does
  const key = (given?.trim() || (await asked(ctx)))?.replace(/\s+/g, "");
  if (!key) return { ok: false };
  const name = keyFor(service);
  await ctx.get(Vault).put(name, key, { caller: ctx.caller });
  // those of services before this one
  for (const its of await keysOf(ws))
    if (its !== name) await ctx.get(Vault).remove(its, { caller: ctx.caller });
  ctx.workspace.publish(ServiceKeyChanged, {});
  return { ok: true };
});

const forgetKey = command(ForgetServiceKey, async (ctx, { confirm = true }) => {
  const sure =
    !confirm ||
    (await confirmed(ctx, {
      title: await ctx.t("key.forget.title", "Forget the key of the speech service?"),
      message: await ctx.t(
        "key.forget.message",
        "The service refuses recordings until you give another key. This one can't be read back: this cannot be undone.",
      ),
      yes: await ctx.t("key.forget", "Forget Key"),
    }));
  if (!sure) return { ok: false };
  for (const its of await keysOf(ctx.workspace))
    await ctx.get(Vault).remove(its, { caller: ctx.caller });
  ctx.workspace.publish(ServiceKeyChanged, {});
  return { ok: true };
});

const keyType = viewType({
  type: SERVICE_KEY_TYPE,
  title: "Key",
  on: [ServiceKeyChanged],
  data: ["where", "state", "set", "forget", "kept"],
  async load({ data }, { workspace: ws, t }) {
    const service = await serviceOf(ws);
    const keys = await keysOf(ws);
    const [other] = keys;
    const kept = !!other;
    const fits = !service || keys.includes(keyFor(service));
    data.where = service
      ? (await searches(ws))
        ? await t(
            "service.all",
            "Every recording is sent to {host}: those that somebody transcribes, and the others for the search.",
            { host: new URL(service.address).host },
          )
        : await t("service.asked", "What somebody transcribes is sent to {host}.", {
            host: new URL(service.address).host,
          })
      : (await own(ws, SERVICE.kind))
        ? await t(
            "service.wrong",
            "The service's address or account is missing or wrong: no recording is sent to it.",
          )
        : await t("service.none", "No recording leaves this application's host.");
    data.state = kept
      ? fits
        ? await t("key.kept", "Its key is in your vault.")
        : await t(
            "key.other",
            "The key in your vault is for {host}, and is not sent to this service: set its own.",
            { host: hostOf(other) },
          )
      : await t("key.missing", "It has no key. A service of your own may need none.");
    data.set = kept ? await t("key.replace", "Replace Key…") : await t("key.set", "Set Key…");
    data.forget = await t("key.forget", "Forget Key");
    data.kept = kept;
  },
  components: ({ data }) => [
    row("root", ["about", "set", ...(data.kept ? ["forget"] : [])], { align: "center" }),
    column("about", ["where", "state"], { weight: 1 }),
    text("where", bind("/where")),
    text("state", bind("/state"), "caption"),
    ...act("set", bind("/set"), "set"),
    ...(data.kept ? act("forget", bind("/forget"), "forget") : []),
  ],
  actions: {
    async set({ ctx }) {
      await ctx.runtime.run(SetServiceKey, {});
    },
    async forget({ ctx }) {
      await ctx.runtime.run(ForgetServiceKey, {});
    },
  },
});

export const keys = () => [setKey, forgetKey, keyType];
