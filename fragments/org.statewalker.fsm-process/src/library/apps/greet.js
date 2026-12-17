var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:triggers/greet.ts
var greet_exports = {};
__export(greet_exports, {
  Greet: () => Greet
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/greet.ts
var Greet = observe({ watch: [] }, () => "done");

// process:__entry__.ts
var triggers = { ...greet_exports };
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
