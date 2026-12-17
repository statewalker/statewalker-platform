var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/hello.ts
var hello_exports = {};
__export(hello_exports, {
  Greet: () => Greet
});
function Greet(ctx) {
  ctx.form("ack");
}

// process:triggers/hello.ts
var hello_exports2 = {};
__export(hello_exports2, {
  Greet: () => Greet2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/hello.ts
var Greet2 = observe({ watch: ["form:ack"] }, (d) => {
  const form = d.get("form:ack");
  if (form?.status === "declined") return "done";
  if (form?.status !== "answered") return void 0;
  return { event: "done", assign: { ack: form.answer?.value } };
});

// process:__entry__.ts
var triggers = { ...hello_exports2 };
var handlers = { "main": { ...hello_exports } };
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
