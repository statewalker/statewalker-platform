var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:triggers/a.ts
var a_exports = {};
__export(a_exports, {
  A: () => A
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/a.ts
var A = observe({ watch: [] }, () => "a");

// process:triggers/b.ts
var b_exports = {};
__export(b_exports, {
  B: () => B
});
var B = observe({ watch: [] }, () => "b");

// process:triggers/final.ts
var final_exports = {};
__export(final_exports, {
  Final: () => Final
});
var Final = observe({ watch: [] }, () => "fin");

// process:triggers/prep.ts
var prep_exports = {};
__export(prep_exports, {
  Prep: () => Prep
});
var Prep = observe({ watch: [] }, () => "go");

// process:__entry__.ts
var triggers = { ...a_exports, ...b_exports, ...final_exports, ...prep_exports };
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
