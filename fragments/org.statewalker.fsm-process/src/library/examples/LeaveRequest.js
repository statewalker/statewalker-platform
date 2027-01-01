var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/leave.ts
var leave_exports = {};
__export(leave_exports, {
  Apply: () => Apply,
  Approve: () => Approve,
  Revise: () => Revise
});
function Apply(ctx) {
  const { employee, request } = ctx.variables;
  ctx.form("request", {
    message: `${employee}, when do you leave?`,
    ...request ? { default: request } : {}
  });
}
function Approve(ctx) {
  const { employee, approver, request } = ctx.variables;
  if (!request) return;
  ctx.form("approval", {
    message: `Approve ${request.days} days of ${request.type} leave for ${employee} from ${request.start}?`,
    ...approver ? { to: { kind: "person", id: approver } } : {}
  });
}
function Revise(ctx) {
  const why = ctx.variables.decision?.comment;
  ctx.form("next", {
    message: `The leave was rejected${why ? `: "${why}"` : ""}. What now?`
  });
}

// process:triggers/leave.ts
var leave_exports2 = {};
__export(leave_exports2, {
  Apply: () => Apply2,
  Approve: () => Approve2,
  Revise: () => Revise2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/leave.ts
var accepted = (r) => r?.status === "answered" && r.answer?.action === "accept" ? r.answer.value : void 0;
var Apply2 = observe({ watch: ["form:request"] }, (d) => {
  const r = d.get("form:request");
  const value = accepted(r);
  if (value) return { event: "applied", assign: { request: value } };
  return r?.status === "declined" ? "declined" : void 0;
});
var Approve2 = observe({ watch: ["form:approval"] }, (d) => {
  const value = accepted(d.get("form:approval"));
  return value && { event: value.decision, assign: { decision: value } };
});
var Revise2 = observe({ watch: ["form:next", "var:revisions"] }, (d) => {
  const value = accepted(d.get("form:next"));
  if (!value) return void 0;
  if (value.choice !== "revise") return "withdraw";
  const revisions = d.get("var:revisions") ?? 0;
  return { event: "revise", assign: { revisions: revisions + 1 } };
});

// process:__entry__.ts
var triggers = { ...leave_exports2 };
var handlers = { "main": { ...leave_exports } };
var exits = {};
var cleanups = {};
var scripted = {};
export {
  cleanups,
  exits,
  handlers,
  scripted,
  triggers
};
