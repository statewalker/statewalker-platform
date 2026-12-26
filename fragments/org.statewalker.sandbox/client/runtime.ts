// The sandbox's runtime (apps/sandbox's runtime.ts, statewalker/statewalker-root#848): the page of
// the iframe on the sandbox's random origin (the fragment's asset `frame.html`, under a Content-Security-Policy with `connect-src 'none'`, so the page
// reaches no network by itself). It waits for its parent, the shell, to hand it two ports: one to
// the broker, one for the shell's run requests. Each run evaluates the user's script as a Worker
// module in CellB, a runtime of its own in this realm (script.ts), with one binding, `BROKER`
// (`call`, `listFiles`, `readFile`, `writeFile`), and the global `fetch` proxied by the broker.
// Nothing here holds authority: the user's script shares this realm and can reach everything in
// it, the ports included, so every check is the broker's.
import type { WorkerModule } from "@statewalker/cellb";
import { type BrokerClient, connectBroker } from "./broker-client.js";
import { CONNECT, READY, type RunResult } from "./protocol.js";
import { proxiedFetch } from "./proxied-fetch.js";
import { runScript } from "./script.js";

async function run(broker: BrokerClient, code: string): Promise<RunResult> {
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  try {
    return await runScript(broker, (await import(/* @vite-ignore */ url)) as WorkerModule);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function start() {
  const parentOrigin = new URLSearchParams(location.hash.slice(1)).get("parent");
  if (!parentOrigin || window.parent === window) return;
  const onConnect = (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== parentOrigin) return;
    if (event.data?.type !== CONNECT || event.ports.length !== 2) return;
    window.removeEventListener("message", onConnect);
    const [brokerPort, controlPort] = event.ports as [MessagePort, MessagePort];
    const broker = connectBroker(brokerPort);
    globalThis.fetch = proxiedFetch(broker);
    controlPort.onmessage = async (message: MessageEvent) => {
      const { id, op, code } = (message.data ?? {}) as { id?: number; op?: string; code?: string };
      if (op !== "run" || typeof code !== "string") return;
      try {
        controlPort.postMessage({ id, value: await run(broker, code) });
      } catch (error) {
        const e = error as { name?: string; message?: string; code?: string };
        controlPort.postMessage({
          id,
          error: { code: e?.code ?? e?.name ?? "Error", message: e?.message ?? String(error) },
        });
      }
    };
  };
  window.addEventListener("message", onConnect);
  window.parent.postMessage({ type: READY }, parentOrigin);
}

start();
