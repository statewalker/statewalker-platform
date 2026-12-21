// The sandbox's commands: the grant read and set, and its view opened, each one declaration with
// its menu items. What a sandbox may be offered is read from the runtime's registry: the commands
// exposed to agents, never a system fragment's nor the sandbox's own.

import {
  type Ctx,
  command,
  fail,
  type ResultOf,
  Views,
  type Workspace,
} from "@statewalker/core.kernel";
import { ACTIVITYBAR } from "@statewalker/system.workbench/api";
import {
  GetGrant,
  type GrantState,
  type OfferedCommand,
  SANDBOX_TYPE,
  SANDBOX_VIEW,
  SetGrant,
  ShowSandbox,
} from "./api.js";
import { checkGrant, isGrantable, SandboxGrantError } from "./grant.js";
import { Grants } from "./grants.js";

/** The commands a sandbox may be granted on this runtime. */
export function offeredCommands(workspace: Workspace): OfferedCommand[] {
  const registry = workspace.registry;
  return registry
    .commands()
    .flatMap(({ id }) => {
      const c = registry.command(id);
      if (!c?.expose.includes("agent") || !isGrantable(id)) return [];
      return [{ id, title: c.title ?? id, access: c.access }];
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function grantState(ctx: Ctx): Promise<GrantState & ResultOf<typeof GetGrant>> {
  const { grant, revision } = await ctx.get(Grants).grant();
  // the grant kept is frozen: its lists are copied for the reply
  const copy = { ...grant, commands: [...grant.commands], network: [...grant.network] };
  return { grant: copy, revision, offered: offeredCommands(ctx.workspace) };
}

export const commands = () => [
  command(GetGrant, async (ctx) => grantState(ctx)),
  command(SetGrant, async (ctx, input) => {
    const offered = offeredCommands(ctx.workspace).map((c) => c.id);
    let checked: ReturnType<typeof checkGrant>;
    try {
      checked = checkGrant(input, offered);
    } catch (e) {
      if (e instanceof SandboxGrantError) return fail(SetGrant, "refused", { reason: e.message });
      throw e;
    }
    await ctx.get(Grants).setGrant(checked);
    return grantState(ctx);
  }),
  command(
    ShowSandbox,
    async (ctx) => ({
      surfaceId: await ctx.get(Views).open({ id: SANDBOX_VIEW, type: SANDBOX_TYPE }),
    }),
    {
      menu: [
        { menu: "view", group: "5", icon: "app-window" },
        { menu: ACTIVITYBAR, icon: "app-window" },
      ],
    },
  ),
];
