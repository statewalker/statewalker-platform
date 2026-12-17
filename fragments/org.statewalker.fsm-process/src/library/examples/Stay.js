var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/stay.ts
var stay_exports = {};
__export(stay_exports, {
  Choose: () => Choose
});
function Choose(ctx) {
  ctx.form("stay", { message: `Where to stay ({ctx.variables.destination})?` });
}

// process:triggers/stay.ts
var stay_exports2 = {};
__export(stay_exports2, {
  Choose: () => Choose2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/stay.ts
var Choose2 = observe({ watch: ["form:stay"] }, (d) => {
  const r = d.get("form:stay");
  const choice = r?.status === "answered" ? r.answer?.value?.choice : void 0;
  return choice && { event: choice, assign: { choice } };
});

// process:__entry__.ts
var triggers = { ...stay_exports2 };
var handlers = { "main": { ...stay_exports } };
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
