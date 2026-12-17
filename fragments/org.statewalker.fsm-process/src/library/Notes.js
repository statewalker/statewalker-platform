var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/notes.ts
var notes_exports = {};
__export(notes_exports, {
  Draft: () => Draft,
  Final: () => Final
});
async function Draft(ctx) {
  await ctx.files.write("notes.md", "# Notes\n\ndraft\n");
}
async function Final(ctx) {
  await ctx.files.write("notes.md", "# Notes\n\nfinal\n");
}

// process:triggers/notes.ts
var notes_exports2 = {};
__export(notes_exports2, {
  Draft: () => Draft2,
  Final: () => Final2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/notes.ts
var Draft2 = observe({ watch: [] }, () => "next");
var Final2 = observe({ watch: [] }, () => "done");

// process:__entry__.ts
var triggers = { ...notes_exports2 };
var handlers = { "main": { ...notes_exports } };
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
