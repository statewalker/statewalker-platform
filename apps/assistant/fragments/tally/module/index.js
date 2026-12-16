// The tally fragment's in-process module (statewalker/statewalker-root#736): what the app runtime
// runs for it. Its commands reach the tally in the fragment's own instance (`ctx.call`); an event
// tells attached clients the surface's update.
//
//   org.statewalker.tally/surface        → { messages }: the surface's creation
//   org.statewalker.tally/event { name } → { messages }: the update (`increment`, `reset`)
//   org.statewalker.tally/state          → { count, events }

const ID = "org.statewalker.tally";

/** The commands, as the fragment's contribution snapshot names them. */
export const COMMANDS = [`${ID}/surface`, `${ID}/event`, `${ID}/state`];

/** @param {import("@statewalker/kernel-legacy.core/runtime").FragmentContext} ctx */
export function init(ctx) {
  ctx.commands.register(`${ID}/surface`, () => ctx.call("surface"));
  ctx.commands.register(`${ID}/event`, async (input) => {
    const update = await ctx.call("event", input?.name);
    ctx.events.emit(`${ID}/changed`, update);
    return update;
  });
  ctx.commands.register(`${ID}/state`, () => ctx.call("state"));
}
