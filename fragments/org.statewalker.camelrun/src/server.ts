// The CamelRun fragment's server part (spike, statewalker/statewalker-root#1065): it manages the
// application through what the host gives it (`ctx.application`), and announces what it changed.
// CamelRun's API needs keys; the fragment names one (`admin`, `tenant`) and the host adds it.

import {
  type ApplicationControl,
  type ApplicationStatus,
  changed,
  defineServer,
  type ServerOf,
} from "@statewalker/core.sdk";
import { type CamelRunApi, CamelRunChanged, type CamelRunTurn } from "./api.js";

interface Run {
  id: string;
  status: string;
  text?: string;
}

const announced = (
  emit: (event: unknown) => void,
  status: ApplicationStatus | undefined,
): ApplicationStatus | null => {
  if (status) emit(changed(CamelRunChanged, { state: status.state }));
  return status ?? null;
};

/** A call of CamelRun's API, with the credential `as`. */
async function call<T>(
  app: ApplicationControl,
  as: "admin" | "tenant",
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await app.fetch(as, path, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`CamelRun: ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

const agentPath = (agent: string) => `/v2/agents/${encodeURIComponent(agent)}`;

/** The workbench's own tenant: made once, its key given to the host to keep. */
async function signUp(app: ApplicationControl) {
  if (await app.has("tenantKey")) return;
  const tenant = await call<{ apiKey: string }>(app, "admin", "POST", "/v2/tenants", {
    name: "workbench",
    initialCreditsUsd: 5,
  });
  await app.keep("tenantKey", tenant.apiKey);
}

const methods = {
  status: async ({ application }) => (await application?.status()) ?? null,
  async start({ application, emit }) {
    const status = await application?.start();
    if (application && status?.state === "running") await signUp(application);
    return announced(emit, status);
  },
  stop: async ({ application, emit }) => announced(emit, await application?.stop()),
  async ask({ application, emit }, agent: string, prompt: string) {
    if (!application) throw new Error("This host runs no external applications");
    await call(application, "tenant", "PUT", agentPath(agent), {
      model: "mock/default",
      builtins: ["codemode"],
    });
    const runs = `${agentPath(agent)}/runs`;
    let run = await call<Run>(application, "tenant", "POST", runs, { prompt, wait: true });
    for (let i = 0; i < 100 && /queued|running|pending/.test(run.status); i++) {
      await new Promise((ok) => setTimeout(ok, 200));
      run = await call<Run>(application, "tenant", "GET", `${runs}/${run.id}`);
    }
    emit(changed(CamelRunChanged, { agent }));
    if (run.status !== "completed") throw new Error(`CamelRun's agent: ${run.status}`);
    return run.text ?? "";
  },
  async history({ application }, agent: string): Promise<CamelRunTurn[]> {
    if (!application || (await application.status()).state !== "running") return [];
    const res = await application.fetch("tenant", `${agentPath(agent)}/runs`);
    if (!res.ok) return []; // no such agent yet
    const { runs } = (await res.json()) as { runs: Run[] };
    return runs.map(({ status, text }) => ({ status, answer: text ?? "" }));
  },
} satisfies ServerOf<CamelRunApi>;

export const server = defineServer(methods);
