// system.tasks' in-process module (statewalker/statewalker-root#736): what the app runtime runs for
// it. Its one command passes a queue operation (src/store.ts, `remoteQueueStore`'s) to the app
// runtime's queue, in the fragment's own instance (`ctx.call`):
//
//   system.tasks/queue <operation> → the operation's answer, or throws the queue's error, its
//                                    `code` kept (`ECANCELED`, ...)

const ID = "system.tasks";

/** The commands, as the fragment's contribution snapshot names them. */
export const COMMANDS = [`${ID}/queue`];

/** @param {import("@statewalker/kernel-legacy.core/runtime").FragmentContext} ctx */
export function init(ctx) {
  ctx.commands.register(`${ID}/queue`, async (operation) => {
    /** @type {{ value?: unknown, error?: string, code?: string }} */
    const answer = await ctx.call("serve", operation);
    if (typeof answer?.error === "string") {
      const error = /** @type {Error & { code?: string }} */ (new Error(answer.error));
      if (typeof answer.code === "string") error.code = answer.code;
      throw error;
    }
    return answer?.value;
  });
}
