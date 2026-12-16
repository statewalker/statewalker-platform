// The notes app's ingress Worker as seam 2 runs it on workerd (statewalker/statewalker-root#737):
// unchanged, but each app runtime object logs its start, so the test sees workerd evict it.
import { AppRuntime as Base } from "../../runtime/worker.js";

export { default } from "../../runtime/worker.js";

export class AppRuntime extends Base {
  constructor(ctx, env) {
    super(ctx, env);
    console.log(`[seam2] start AppRuntime ${ctx.id.name}`);
  }
}
