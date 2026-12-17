// The sandbox's commands: the grant read and set, and its view opened. What a sandbox may be
// offered is read from the runtime's registry: the commands exposed to agents, never a system
// fragment's nor the sandbox's own.

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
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
import { checkGrant, isGrantable } from "./grant.js";
import type { Link } from "./server.js";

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

export async function grantState(f: Link, workspace: Workspace): Promise<GrantState> {
  const { grant, revision } = await f.server.grant();
  return { grant, revision, offered: offeredCommands(workspace) };
}

/** After a change: the sandbox view, if open, reads again. */
async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(SANDBOX_VIEW))
    views.reload(SANDBOX_VIEW).catch(() => {
      // closed meanwhile
    });
}

export async function setGrant(f: Link, scope: CommandScope, input: unknown) {
  const offered = offeredCommands(scope.workspace).map((c) => c.id);
  const checked = checkGrant((input ?? {}) as never, offered);
  await f.server.setGrant(checked);
  await refresh(scope.workspace);
  return grantState(f, scope.workspace);
}

export const commands = (f: Link) => [
  command(GetGrant, (scope) => grantState(f, scope.workspace), "Sandbox Grant"),
  command(SetGrant, (scope, input) => setGrant(f, scope, input), "Set Sandbox Grant"),
  command(
    ShowSandbox,
    async (scope) => ({
      surfaceId: await scope.workspace
        .require(Views)
        .open({ id: SANDBOX_VIEW, type: SANDBOX_TYPE }),
    }),
    "Sandbox",
  ),
];

export const menus = () => [
  menu(ShowSandbox, { menu: "view", title: "Sandbox", group: "5", icon: "app-window" }),
  menu(ShowSandbox, { menu: ACTIVITYBAR, title: "Sandbox", icon: "app-window" }),
];
