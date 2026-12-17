var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:triggers/nap.ts
var nap_exports = {};
__export(nap_exports, {
  Sleep: () => Sleep
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/nap.ts
var Sleep = observe({ watch: [] }, () => void 0);

// process:__entry__.ts
var triggers = { ...nap_exports };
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
