// The keyed-instances test application with an alarm port (tests/alarm-port.test.ts,
// statewalker/statewalker-root#995): every object's alarm goes to an `AlarmHolder` of its own,
// as a facet's alarm goes to its supervisor (a facet cannot set alarms). The holder records what it
// was given and, when its alarm comes, runs the object's alarm through `call("alarm")`.

import { DurableObject } from "cloudflare:workers";
import type { AlarmPort } from "@statewalker/core.app-runtime";
import { runtimeWorker } from "../../src/workers.js";
import { keyedCatalog } from "./keyed-catalog.js";

type Stub = { call(method: string, args: unknown[]): Promise<unknown> };
type Namespace<T> = { getByName(name: string): T };
interface HolderEnv {
  HOLDER: Namespace<HolderStub>;
  RUNTIME: Namespace<Stub>;
  FRAGMENT: Namespace<Stub>;
}
type AlarmRecord = { binding: string; name: string; at?: number; deleted?: boolean };
/** An `AlarmHolder` as its stub answers: every method over RPC. */
interface HolderStub {
  set(binding: string, name: string, at: number): Promise<void>;
  delete(binding: string, name: string): Promise<void>;
  record(): Promise<AlarmRecord | null>;
}

export class AlarmHolder extends DurableObject<HolderEnv> {
  #kv = (
    this.ctx.storage as unknown as {
      kv: { get(k: string): unknown; put(k: string, v: unknown): void };
    }
  ).kv;
  async set(binding: string, name: string, at: number) {
    this.#kv.put("record", { binding, name, at } satisfies AlarmRecord);
    await this.ctx.storage.setAlarm(at);
  }
  async delete(binding: string, name: string) {
    this.#kv.put("record", { binding, name, deleted: true } satisfies AlarmRecord);
    await this.ctx.storage.deleteAlarm();
  }
  record() {
    return (this.#kv.get("record") as AlarmRecord | undefined) ?? null;
  }
  async alarm() {
    const r = this.record();
    if (!r) return;
    const ns = r.binding === "RUNTIME" ? this.env.RUNTIME : this.env.FRAGMENT;
    await ns.getByName(r.name).call("alarm", []);
  }
}

const worker = runtimeWorker(keyedCatalog, {
  alarms: ({ ctx, env, kind }): AlarmPort => {
    const binding = kind === "runtime" ? "RUNTIME" : "FRAGMENT";
    const name = ctx.id.name ?? "";
    const holder = () => (env as HolderEnv).HOLDER.getByName(name);
    return {
      set: (at) => void holder().set(binding, name, at),
      delete: () => void holder().delete(binding, name),
    };
  },
});
export const { AppRuntimeDO, FragmentDO, ProfileDO, RuntimeEntrypoint } = worker;
export default {
  fetch(request: Request, env: HolderEnv) {
    const url = new URL(request.url);
    // the test reads a holder's record here
    if (url.pathname === "/test/alarm")
      return env.HOLDER.getByName(url.searchParams.get("name") ?? "")
        .record()
        .then((r) => Response.json(r));
    return worker.default.fetch(request, env as never);
  },
};
