// The notes fragment's in-process module (statewalker/statewalker-root#735): what the app runtime
// runs for it. Its commands keep the notes in the fragment's own instance (`ctx.call`), and tell
// attached clients what changed.
//
//   org.statewalker.notes/list               → [{ id, text, at }]
//   org.statewalker.notes/add { text }       → { id, text, at, count }
//   org.statewalker.notes/remove { id }      → { id }

const ID = "org.statewalker.notes";

/** The commands, as the fragment's contribution snapshot names them. */
export const COMMANDS = [`${ID}/list`, `${ID}/add`, `${ID}/remove`];

/** @param {import("@statewalker/kernel-legacy.core/runtime").FragmentContext} ctx */
export function init(ctx) {
  ctx.commands.register(`${ID}/list`, () => ctx.call("list"));
  ctx.commands.register(`${ID}/add`, async (input) => {
    const note = await ctx.call("add", input?.text);
    ctx.events.emit(`${ID}/changed`, { added: note.id });
    return note;
  });
  ctx.commands.register(`${ID}/remove`, async (input) => {
    const removed = await ctx.call("remove", input?.id);
    ctx.events.emit(`${ID}/changed`, { removed: removed.id });
    return removed;
  });
}
