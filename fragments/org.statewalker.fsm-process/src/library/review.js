var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/review.ts
var review_exports = {};
__export(review_exports, {
  Approve: () => Approve
});
function Approve(ctx) {
  ctx.form("approved");
}

// process:triggers/review.ts
var review_exports2 = {};
__export(review_exports2, {
  Approve: () => Approve2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/review.ts
var Approve2 = observe({ watch: ["form:approved"] }, (d) => {
  const form = d.get("form:approved");
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return void 0;
  const decision = form.answer?.value?.decision;
  return decision ? { event: decision, assign: { decision } } : void 0;
});

// process:__entry__.ts
var triggers = { ...review_exports2 };
var handlers = { "main": { ...review_exports } };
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
