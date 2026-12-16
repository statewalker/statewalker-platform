// The notes fragment's Worker as seam 2 runs it on workerd (statewalker/statewalker-root#737):
// unchanged, but each instance logs its start, so the test sees workerd evict it.
import { NotesFragment as Base } from "../../fragments/notes/server/index.js";

export * from "../../fragments/notes/server/index.js";
export { default } from "../../fragments/notes/server/index.js";

export class NotesFragment extends Base {
  constructor(ctx, env) {
    super(ctx, env);
    console.log(`[seam2] start NotesFragment ${ctx.id.name}`);
  }
}
