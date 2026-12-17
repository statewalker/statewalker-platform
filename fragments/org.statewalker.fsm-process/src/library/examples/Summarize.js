var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/summarize.ts
var summarize_exports = {};
__export(summarize_exports, {
  Paste: () => Paste,
  Review: () => Review
});
function Paste(ctx) {
  ctx.form("source");
}
function Review(ctx) {
  ctx.form("ok", {
    message: `Publish "${ctx.variables.title}"?`,
    display: { kind: "file", path: "summary.md", label: "The summary" }
  });
}

// process:scripted/draft.ts
var draft_exports = {};
__export(draft_exports, {
  Draft: () => Draft
});
async function Draft(call) {
  const shorter = /shorter/i.test(call.prompt);
  const text = shorter ? "The build broke for three days: a stale cache. The cache key now includes the lockfile.\n" : "The nightly build failed for three days because the cache key ignored the lockfile, so an\nold dependency was restored. Clearing the cache fixed it; the key now hashes the lockfile.\n";
  await call.files.write("/summary.md", [new TextEncoder().encode(text)]);
  return {
    outputs: { title: shorter ? "Short: why the build broke" : "Why the build broke" },
    summary: shorter ? "A shorter summary." : "A first summary."
  };
}

// process:triggers/summarize.ts
var summarize_exports2 = {};
__export(summarize_exports2, {
  Draft: () => Draft2,
  Paste: () => Paste2,
  Review: () => Review2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/summarize.ts
var Paste2 = observe({ watch: ["form:source"] }, (d) => {
  const r = d.get("form:source");
  return r?.status === "answered" && r.answer?.value ? { event: "pasted", assign: { source: r.answer.value } } : void 0;
});
var Draft2 = observe(
  { watch: ["var:title", "file:/summary.md"] },
  (d) => d.get("var:title") && d.get("file:/summary.md") ? "drafted" : void 0
);
var Review2 = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok");
  const value = r?.status === "answered" ? r.answer?.value : void 0;
  if (!value) return void 0;
  const reason = value.comment ?? "The reviewer gave no reason.";
  return value.decision === "approve" ? { event: "approve", assign: { review: value } } : { event: "reject", facts: { reason }, assign: { review: value } };
});

// process:__entry__.ts
var triggers = { ...summarize_exports2 };
var handlers = { "main": { ...summarize_exports } };
var exits = {};
var cleanups = {};
var scripted = { ...draft_exports };
export {
  cleanups,
  exits,
  handlers,
  scripted,
  triggers
};
