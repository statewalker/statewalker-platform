var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/expense.ts
var expense_exports = {};
__export(expense_exports, {
  Approve: () => Approve,
  Attach: () => Attach,
  Describe: () => Describe
});
function Describe(ctx) {
  ctx.form("details");
}
function Attach(ctx) {
  ctx.form("receipt");
}
async function Approve(ctx) {
  const { title, amount } = ctx.variables.expense ?? {};
  await ctx.files.write(
    "summary.md",
    `# ${title}

Amount: **${amount}** ${ctx.variables.currency ?? ""}
`
  );
  ctx.show("summary", { kind: "file", path: "summary.md", label: "Summary" });
  const { approver } = ctx.variables;
  ctx.form("ok", approver ? { to: { kind: "person", id: approver } } : void 0);
}

// process:triggers/expense.ts
var expense_exports2 = {};
__export(expense_exports2, {
  Approve: () => Approve2,
  Attach: () => Attach2,
  Describe: () => Describe2,
  Done: () => Done
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/expense.ts
var Describe2 = observe({ watch: ["form:details"] }, (d) => {
  const form = d.get("form:details");
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return void 0;
  return { event: "described", assign: { expense: form.answer?.value } };
});
var Attach2 = observe({ watch: ["form:receipt"] }, (d) => {
  const form = d.get("form:receipt");
  if (form?.status === "declined") return "attached";
  if (form?.status !== "answered") return void 0;
  return { event: "attached", assign: { receipt: form.answer?.value } };
});
var Approve2 = observe({ watch: ["form:ok"] }, (d) => {
  const form = d.get("form:ok");
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return void 0;
  return form.answer?.value?.decision;
});
var Done = observe({ watch: [] }, () => "closed");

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
