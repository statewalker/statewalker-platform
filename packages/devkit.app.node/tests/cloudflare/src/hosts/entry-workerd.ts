// The measured application's Worker (statewalker/statewalker-root#984): the one Worker of a host,
// as tests/fixtures/workflows-app, behind a key. Its address is public and its development routes
// are open (wrangler.jsonc), so a request without the deployment's MEASURE_KEY is a 404, and so is
// every request while the secret is not set. Beside the platform's edge, the measurement's routes:
//   GET /measure/ping                                 { colo }: the network's part of a call
//   GET /measure/in-flight?from=object|request&k=…&run=…   limits.ts
// Each reply carries `x-worker-ms`: the time in the Worker, without the network to it.
import { runtimeSupervisor, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { catalog } from "../../catalog.js";
import release from "../../workerd/runtime-release.json";
// biome-ignore lint/suspicious/noTsIgnore: the file exists once the build wrote it, not before
// @ts-ignore
import shared from "../../workerd/shared-modules.json";
import { inFlight, type LimitsEnv } from "./limits.js";

export { LimitsDO } from "./limits.js";

const worker = runtimeWorker(catalog, { shared });
export const {
  FragmentDO,
  FragmentWorkflow,
  ProfileDO,
  ArchiveStoreDO,
  RuntimeEntrypoint,
  LoaderForward,
} = worker;
export const { AppRuntimeDO, RuntimeNamespace, RuntimeSupervision } = runtimeSupervisor(release);

type Env = Parameters<typeof worker.default.fetch>[1] & LimitsEnv & { MEASURE_KEY?: string };

const digest = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
/** Whether the request carries the deployment's key (compared by digest: equal lengths). */
async function allowed(request: Request, key: string | undefined): Promise<boolean> {
  if (!key) return false;
  const [a, b] = await Promise.all([
    digest(request.headers.get("x-measure-key") ?? ""),
    digest(key),
  ]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] as number) ^ (b[i] as number);
  return diff === 0;
}

async function answer(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/measure/ping")
    return Response.json({ colo: (request as { cf?: { colo?: string } }).cf?.colo ?? null });
  if (url.pathname === "/measure/in-flight") {
    const k = Math.min(Number(url.searchParams.get("k")) || 1, 32);
    const run = url.searchParams.get("run") ?? "";
    return Response.json(
      url.searchParams.get("from") === "object"
        ? await env.LIMITS.getByName(run).inFlight(k, run)
        : await inFlight(env.LOADER, k, run),
    );
  }
  return worker.default.fetch(request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!(await allowed(request, env.MEASURE_KEY))) return new Response(null, { status: 404 });
    const start = Date.now();
    const reply = await answer(request, env);
    const out = new Response(reply.body, reply);
    out.headers.set("x-worker-ms", String(Date.now() - start));
    return out;
  },
};
