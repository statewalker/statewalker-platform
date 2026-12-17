var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/travel.ts
var travel_exports = {};
__export(travel_exports, {
  Choose: () => Choose
});
function Choose(ctx) {
  ctx.form("travel", { message: `How to get there ({ctx.variables.destination})?` });
}

// process:triggers/travel.ts
var travel_exports2 = {};
__export(travel_exports2, {
  Choose: () => Choose2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/travel.ts
var Choose2 = observe({ watch: ["form:travel"] }, (d) => {
  const r = d.get("form:travel");
  const choice = r?.status === "answered" ? r.answer?.value?.choice : void 0;
  return choice && { event: choice, assign: { choice } };
});

// process:__entry__.ts
var triggers = { ...travel_exports2 };
var handlers = { "main": { ...travel_exports } };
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
