// The hello fragment's in-process module (statewalker/statewalker-root#736): what the app runtime
// runs for it. Its commands keep the greetings in the fragment's own instance (`ctx.call`), and
// tell attached clients what changed.
//
//   org.statewalker.hello/greetings      → { count, last }
//   org.statewalker.hello/greet { name } → { message, count }

const ID = "org.statewalker.hello";

/** The commands, as the fragment's contribution snapshot names them. */
export const COMMANDS = [`${ID}/greetings`, `${ID}/greet`];

/** @param {import("@statewalker/kernel-legacy.core/runtime").FragmentContext} ctx */
export function init(ctx) {
  ctx.commands.register(`${ID}/greetings`, () => ctx.call("greetings"));
  ctx.commands.register(`${ID}/greet`, async (input) => {
    const greeting = await ctx.call("greet", input?.name);
    ctx.events.emit(`${ID}/changed`, { count: greeting.count });
    return greeting;
  });
}
