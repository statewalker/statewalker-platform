var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/triage.ts
var triage_exports = {};
__export(triage_exports, {
  Report: () => Report
});
function Report(ctx) {
  ctx.form("issue");
}

// process:scripted/classify.ts
var classify_exports = {};
__export(classify_exports, {
  Classify: () => Classify
});
var COMPONENT = {
  type: "object",
  properties: { component: { type: "string", enum: ["billing", "search", "login"] } },
  required: ["component"]
};
async function Classify(call, { signal }) {
  const ask = call.tools.find((t) => t.name === "ask");
  if (!ask) throw new Error("Classify needs the ask tool");
  const result = await ask.run(
    { message: "Which component is affected?", schema: COMPONENT },
    { signal }
  );
  const component = result.value?.component ?? "search";
  return {
    outputs: { severity: component === "search" ? "low" : "high", component },
    summary: `Classified as ${component}.`
  };
}

// process:triggers/triage.ts
var triage_exports2 = {};
__export(triage_exports2, {
  Classify: () => Classify2,
  Report: () => Report2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/triage.ts
var Report2 = observe({ watch: ["form:issue"] }, (d) => {
  const r = d.get("form:issue");
  return r?.status === "answered" && r.answer?.value ? { event: "reported", assign: { issue: r.answer.value } } : void 0;
});
var Classify2 = observe({ watch: ["var:severity", "var:component"] }, (d) => {
  const severity = d.get("var:severity");
  return d.get("var:component") && (severity === "high" || severity === "low") ? severity : void 0;
});

// process:__entry__.ts
var triggers = { ...triage_exports2 };
var handlers = { "main": { ...triage_exports } };
var exits = {};
var cleanups = {};
var scripted = { ...classify_exports };
export {
  cleanups,
  exits,
  handlers,
  scripted,
  triggers
};
