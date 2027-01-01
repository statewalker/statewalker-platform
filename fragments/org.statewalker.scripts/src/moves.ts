// A project whose folder is renamed or moved by a member's command keeps what the fragment holds of
// it: the data, the variables, the grant, the runs, the versions and the schedules that are on.

import { hasScripts } from "./commands.js";
import { followSchedules } from "./following.js";
import { followingMoves } from "./keys.js";
import { Building } from "./scripts.js";

export const followMoves = followingMoves(hasScripts, async (ctx, folders, projects) => {
  await ctx.workspace.requireFor(Building, undefined).moved(folders, projects);
  for (const { to } of projects) await followSchedules(ctx, to);
});
