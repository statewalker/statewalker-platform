// The notes-export fragment's in-process module (statewalker/statewalker-root#736): what the app
// runtime runs for it. `export` reads the notes through the notes fragment's own command (the
// fragment it requires) and keeps the export in notes-export's own instance (`ctx.call`).
//
//   org.statewalker.notes-export/list             → { version, exports: [{ id, count, text, at, version }] }
//   org.statewalker.notes-export/export { call? } → { id, count, text, at, version, signature? }

const ID = "org.statewalker.notes-export";
const NOTES = "org.statewalker.notes";

/** The commands, as the fragment's contribution snapshot names them. */
export const COMMANDS = [`${ID}/list`, `${ID}/export`];

/** @param {import("@statewalker/kernel-legacy.core/runtime").FragmentContext} ctx */
export function init(ctx) {
  ctx.commands.register(`${ID}/list`, () => ctx.call("list"));
  ctx.commands.register(`${ID}/export`, async (input) => {
    const notes = /** @type {{ text: string }[]} */ (await ctx.commands.call(`${NOTES}/list`));
    const made = await ctx.call("create", {
      notes: notes.map(({ text }) => ({ text })),
      ...(input?.call === undefined ? {} : { call: input.call }),
    });
    ctx.events.emit(`${ID}/changed`, { exported: made.id });
    return made;
  });
}
