var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:triggers/item.ts
var item_exports = {};
__export(item_exports, {
  Work: () => Work
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/item.ts
var Work = observe({ watch: [] }, () => "done");

// process:__entry__.ts
var triggers = { ...item_exports };
var handlers = {};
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
