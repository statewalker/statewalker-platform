// The scenario every runtime runs. `api(path, init)` is the runtime's fetch (HTTP to workerd or a
// CellB host, or a CellB runtime's own fetch); `sleep()` puts every object to sleep (idle eviction,
// or a process restart); `idle(ms, keepPaths)` waits while pinging keepPaths, so only the objects
// not pinged go idle.

export const COMBOS = [
  { placement: "stub", wiring: "eager" }, // A, separate DOs of one project
  { placement: "stub", wiring: "lazy" }, // B
  { placement: "service", wiring: "eager" }, // A, each fragment its own Worker (project)
  { placement: "service", wiring: "lazy" }, // B
  { placement: "facet", wiring: "eager" }, // C, facets of the configuration
  { placement: "facet", wiring: "lazy" },
  { placement: "loader", wiring: "eager" }, // C, dynamic Workers as facets
  { placement: "loader", wiring: "lazy" },
];

const MD = "# Notes\n\nFirst line.\n\n## Todo\n\nWrite the report.";

export async function runScenario({ api, sleep, label, combos = COMBOS, log = console.log }) {
  const results = [];
  const tag = Math.random().toString(36).slice(2, 6);
  for (const c of combos) {
    const id = `${label}-${c.placement}-${c.wiring}-${tag}`;
    const r = { ...c, id, before: {}, after: {} };
    results.push(r);
    try {
      let t0 = Date.now();
      const created = await api(`/apps/notes/configs/${id}?placement=${c.placement}&wiring=${c.wiring}`, { method: "POST" });
      r.before.createMs = Date.now() - t0;
      r.before.create = created.wake ?? created;
      if (!created.ok) throw new Error(JSON.stringify(created).slice(0, 400));
      const put = await api(`/configs/${id}/resource/notes/readme.md?view=markdown`, { method: "PUT", body: MD });
      if (put.error) throw new Error(put.error.slice(0, 400));
      const got = await api(`/configs/${id}/resource/notes/readme.md?view=markdown`);
      r.before.headings = got.result?.headings?.map((h) => h.text);
      r.before.state = await api(`/configs/${id}/state`);
      r.ok = true;
    } catch (e) {
      r.ok = false;
      r.error = String(e).slice(0, 500);
    }
  }
  log(`[${label}] created ${results.filter((r) => r.ok).length}/${results.length}; putting them to sleep`);
  const sleepInfo = await sleep();
  for (const r of results) {
    if (!r.ok) continue;
    try {
      // the first request after the sleep: wake + rebuild + a markdown read, as the client sees it
      let t0 = Date.now();
      const got = await api(`/configs/${r.id}/resource/notes/readme.md?view=markdown`);
      r.after.firstRequestMs = Date.now() - t0;
      if (got.error) throw new Error(got.error.slice(0, 400));
      r.after.headings = got.result?.headings?.map((h) => h.text);
      r.after.callsAtFirstRequest = got.callsSinceWake;
      const state = await api(`/configs/${r.id}/state`);
      r.after.wake = state.wake;
      r.after.lazyConnects = state.lazyConnects;
      r.after.commands = state.workspace.commands;
      r.after.adapters = state.workspace.adapters.resource;
      r.after.extensions = state.workspace.extensions["workspace.views"]?.map((e) => e.view);
      // commands, then the write-back, after the wake
      const list = await api(`/configs/${r.id}/command/files.list`, { method: "POST", body: JSON.stringify({ project: "notes" }) });
      r.after.filesList = list.result ?? list.error;
      const hd = await api(`/configs/${r.id}/command/markdown.headings`, {
        method: "POST",
        body: JSON.stringify({ project: "notes", path: "readme.md" }),
      });
      r.after.headingsCommand = hd.result?.map((h) => h.text) ?? hd.error;
      await api(`/configs/${r.id}/resource/notes/readme.md?view=markdown`, { method: "PUT", body: MD + "\n\n## Done" });
      const again = await api(`/configs/${r.id}/resource/notes/readme.md?view=markdown`);
      r.after.headingsAfterWrite = again.result?.headings?.map((h) => h.text);
      const stats = await api(`/configs/${r.id}/command/markdown.stats`, { method: "POST", body: "{}" });
      r.after.markdownParses = stats.result?.[0]?.n ?? stats.error;
      r.woke = state.wake.wakes > r.before.create.wakes;
      r.works =
        r.after.headings?.join() === "Notes,Todo" &&
        r.after.headingsCommand?.join?.() === "Notes,Todo" &&
        r.after.headingsAfterWrite?.join() === "Notes,Todo,Done" &&
        Array.isArray(r.after.filesList);
    } catch (e) {
      r.works = false;
      r.error = String(e).slice(0, 500);
    }
  }
  return { sleepInfo, results };
}

export function summarize(results) {
  return results.map((r) => ({
    variant: `${r.wiring === "eager" ? "A" : "B"}${r.placement === "facet" || r.placement === "loader" ? "/C" : ""} ${r.placement}/${r.wiring}`,
    created: r.ok,
    woke: r.woke,
    works: r.works,
    wakeMs: r.after.wake?.ms,
    callsDuringWake: r.after.wake?.callsDuringWake,
    firstRequestMs: r.after.firstRequestMs,
    callsAtFirstRequest: r.after.callsAtFirstRequest,
    lazyConnects: r.after.lazyConnects,
    parses: r.after.markdownParses,
    error: r.error?.slice(0, 160),
  }));
}

/** RPC behaviour across eviction, on configurations with the stub placement. */
export async function runProbes({ api, idle, label, log = console.log }) {
  const tag = Math.random().toString(36).slice(2, 6);
  const mk = async (n) => {
    const id = `${label}-probe${n}-${tag}`;
    await api(`/apps/notes/configs/${id}?placement=stub&wiring=lazy`, { method: "POST" });
    return id;
  };
  const p = (id, name) => api(`/configs/${id}/probe/${name}`);
  const frag = (id, what) => api(`/instances/FILES/${id}/org.example.files/${what}`);
  const out = {};
  // 1. Does holding a stub or an RpcTarget keep the fragment instance awake? (config pinged)
  const [p1, p2, p3] = [await mk(1), await mk(2), await mk(3)];
  out.p1_holdStub = await p(p1, "hold-stub");
  out.p2_holdRpcTarget = await p(p2, "hold-rpc-target");
  out.p3_controlTouch = await frag(p3, "whoami"); // woken by the Worker, nothing holds it
  log(`[${label}] probes: fragments idle, configurations kept awake`);
  await idle([`/configs/${p1}/ping`, `/configs/${p2}/ping`, `/configs/${p3}/ping`]);
  out.p1_heldStubCallAfterIdle = await p(p1, "held-stub-call");
  out.p2_rpcTargetCallAfterIdle = await p(p2, "rpc-target-call");
  out.p3_controlAfterIdle = await frag(p3, "whoami");
  // 2. Forced eviction of the fragment instance (ctx.abort), then the held stub and RpcTarget
  const p4 = await mk(4);
  out.p4_holdStub = await p(p4, "hold-stub");
  out.p4_holdRpcTarget = await p(p4, "hold-rpc-target");
  out.p4_abortFragment = await p(p4, "abort-fragment");
  out.p4_fragmentAfterAbort = await frag(p4, "whoami");
  out.p4_heldStubCallAfterAbort = await p(p4, "held-stub-call");
  out.p4_heldStubCallAgain = await p(p4, "held-stub-call");
  out.p4_rpcTargetCallAfterAbort = await p(p4, "rpc-target-call");
  // 3. A callback (a stub of the configuration) kept by the fragment, after the configuration is evicted
  const p5 = await mk(5);
  out.p5_giveCallback = await p(p5, "give-callback");
  out.p5_callbackWhileAlive = await frag(p5, "call-remembered");
  out.p5_abortConfig = await p(p5, "abort-self");
  out.p5_callbackAfterConfigAbort = await frag(p5, "call-remembered");
  out.p5_configAfterAbort = await api(`/configs/${p5}/ping`);
  // 4. What can be stored, and stubs across Workers (service binding)
  out.storeStub = await p(p1, "store-stub");
  out.storeExportsHandle = await p(p1, "store-exports-handle");
  out.serviceReturnsStub = await p(p1, "service-stub");
  out.serviceTakesCallback = await p(p1, "service-callback");
  out.hostAfterProbes = await api("/__host").catch(() => undefined);
  return out;
}
