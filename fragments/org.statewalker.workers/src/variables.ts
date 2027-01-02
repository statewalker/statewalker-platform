// The variables that a member sets for a project's Worker, beside those of its settings. A secret's
// value is in the owner's vault, as those of the scripts are.

import {
  type Ctx,
  command,
  fail,
  isVaultRef,
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import { RemoveVariable, SetVariable, type Variable, Workers } from "./api.js";
import { type Chosen, chosen, mayWrite } from "./chosen.js";
import { unsetOf } from "./site.js";

export const secretKey = async (workspace: Workspace, uri: string, name: string) =>
  `workers/${await workspace.requireFor(Workers, undefined).key(uri)}/${name}`;

/** How long a request waits for the owner's page to ask for the vault's password (ms). */
const PATIENCE = 5000;

/** The secrets of the project at `uri`; null when the vault gives none. */
export async function secretsOf(
  workspace: Workspace,
  uri: string,
  names: string[],
): Promise<Record<string, string> | null> {
  const keys = await Promise.all(
    names.map(async (name) => [name, vaultRef(await secretKey(workspace, uri, name))] as const),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), PATIENCE);
  });
  const filled = workspace
    .require(Vault)
    .fill<Record<string, string>>(Object.fromEntries(keys))
    .catch(() => undefined);
  try {
    const values = await Promise.race([filled, late]);
    // a vault that gives nothing gives the reference back
    return values && !Object.values(values).some(isVaultRef) ? values : null;
  } finally {
    clearTimeout(timer);
  }
}

const as = ({ caller }: Pick<Ctx, "caller">) => (caller ? { caller } : {});

/** Variables are people's to set: an agent would choose what a Worker reaches. */
function mayChange(ctx: Ctx, { project }: Chosen) {
  if (ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).agent !== undefined)
    throw new AuthError(403, "The variables of a Worker are set by people");
  mayWrite(ctx, project.uri);
}

/** Asks for what is not given; undefined when the person cancels. */
async function asked(
  ctx: Ctx,
  { project, site }: Chosen,
  set: readonly Variable[],
  name?: string,
  secret = true,
) {
  const { choice, values } = await ctx.get(Workbench).ask({
    title: await ctx.t("variable.title", "Set a variable of {name}", { name: project.name }),
    message: await ctx.t(
      "variable.message",
      "The Worker reads it from env, before one of the same name in its settings. It starts again with it.",
    ),
    inputs: [
      {
        name: "name",
        label: await ctx.t("variable.name", "Name"),
        value: name ?? unsetOf(site, set)[0] ?? "",
        required: true,
      },
      {
        name: "value",
        label: await ctx.t("variable.value", "Value"),
        type: "password",
        required: true,
      },
      {
        name: "secret",
        label: await ctx.t("variable.secret", "Secret: kept in the owner's vault"),
        type: "checkbox",
        value: secret,
      },
    ],
    choices: [
      { id: "set", label: await ctx.t("variable.ok", "Set it"), variant: "primary" },
      { id: "cancel", label: await ctx.t("erase.cancel", "Cancel") },
    ],
  });
  if (choice !== "set") return undefined;
  return {
    name: String(values.name ?? "").trim(),
    value: String(values.value ?? ""),
    secret: values.secret === true,
  };
}

export const variableCommands = [
  command(SetVariable, async (ctx, { project: at, ...given }) => {
    const its = await chosen(ctx, at);
    if (!its) return fail(SetVariable, "not-found", { project: at ?? "" });
    mayChange(ctx, its);
    const all = await its.worker.variables();
    const had = all.find((v) => v.name === given.name);
    const secret = given.secret ?? had?.secret ?? true;
    const { name, value } = given;
    const wanted =
      name !== undefined && value !== undefined
        ? { name, value, secret }
        : await asked(ctx, its, all, name, secret);
    if (!wanted) return { set: false };
    if (!/^[A-Za-z_]\w{0,63}$/.test(wanted.name))
      return fail(SetVariable, "bad-name", { name: wanted.name });
    const key = await secretKey(ctx.workspace, its.project.uri, wanted.name);
    if (wanted.secret)
      try {
        // the vault refuses anyone but the owner
        await ctx.get(Vault).put(key, wanted.value, as(ctx));
      } catch (e) {
        if (e instanceof AuthError) throw e;
        return fail(SetVariable, "still-locked", { reason: String((e as Error)?.message ?? e) });
      }
    else if (all.some((v) => v.name === wanted.name && v.secret))
      await ctx.get(Vault).remove(key, as(ctx));
    const variable: Variable = {
      name: wanted.name,
      secret: wanted.secret,
      ...(!wanted.secret && { value: wanted.value }),
    };
    await its.worker.setVariable(variable);
    return { set: true };
  }),
  command(RemoveVariable, async (ctx, { project: at, name, confirm = true }) => {
    const its = await chosen(ctx, at);
    if (!its) return fail(RemoveVariable, "not-found", { project: at ?? "" });
    mayChange(ctx, its);
    const had = (await its.worker.variables()).find((v) => v.name === name);
    if (
      had &&
      confirm &&
      !(await confirmed(
        ctx,
        had.secret
          ? {
              title: await ctx.t("variable.forget.title", "Remove the secret {name}?", { name }),
              message: await ctx.t(
                "variable.forget.message",
                "Its value leaves the vault and nobody is shown it again: this cannot be undone.",
              ),
              yes: await ctx.t("variable.forget.yes", "Remove Secret"),
            }
          : {
              title: await ctx.t("variable.remove.title", "Remove the variable {name}?", { name }),
              undo: true,
              yes: await ctx.t("variable.remove.yes", "Remove Variable"),
            },
      ))
    )
      return { removed: false };
    if (had?.secret) {
      await ctx.get(Vault).remove(await secretKey(ctx.workspace, its.project.uri, name), as(ctx));
    }
    const removed = await its.worker.removeVariable(name);
    if (removed && had && !had.secret)
      await offerUndo(
        ctx,
        await ctx.t("variable.removed", "Variable removed: {name}", { name }),
        SetVariable,
        { project: its.project.uri, name, value: had.value ?? "", secret: false },
      );
    return { removed };
  }),
];
