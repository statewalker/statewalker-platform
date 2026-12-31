var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/expense.ts
var expense_exports = {};
__export(expense_exports, {
  Collect: () => Collect,
  Review: () => Review
});
function Collect(ctx) {
  ctx.form("details");
}
function Review(ctx) {
  const { title, amount, approver } = ctx.variables.expense ?? {};
  ctx.form("ok", {
    ...title ? { message: `Approve "${title}", ${amount}?` } : {},
    ...approver ? { to: { kind: "person", id: approver } } : {}
  });
}

// process:triggers/expense.ts
var expense_exports2 = {};
__export(expense_exports2, {
  Collect: () => Collect2,
  Review: () => Review2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/expense.ts
var Collect2 = observe({ watch: ["form:details"] }, (d) => {
  const r = d.get("form:details");
  if (r?.status === "answered" && r.answer?.action === "accept")
    return { event: "collected", assign: { expense: r.answer.value } };
  return r?.status === "declined" ? "collected" : void 0;
});
var Review2 = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok");
  const event = r?.status === "answered" && r.answer?.action === "accept" ? r.answer.value.decision : r?.status === "declined" ? "declined" : void 0;
  return event && { event, assign: { decision: event } };
});

// process:__entry__.ts
var triggers = { ...expense_exports2 };
var handlers = { "main": { ...expense_exports } };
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
