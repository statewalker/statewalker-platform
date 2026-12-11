// The module a Worker Loader loads for one fragment (variant C, dynamic Worker): its class
// `Fragment` runs as a facet of the runtime configuration. FRAGMENT is replaced at build time.
import { fragmentInstanceClass } from "./instance.js";
import { FRAGMENTS } from "./fragments.js";
export const Fragment = fragmentInstanceClass(FRAGMENTS[FRAGMENT]);
export default { fetch: () => new Response("fragment module") };
