var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/ballot.ts
var ballot_exports = {};
__export(ballot_exports, {
  Cast: () => Cast
});
function Cast(ctx) {
  const { voter, question } = ctx.variables;
  ctx.form("ballot", {
    ...question ? { message: question } : {},
    ...voter ? { to: { kind: "person", id: voter } } : {}
  });
}

// process:triggers/ballot.ts
var ballot_exports2 = {};
__export(ballot_exports2, {
  Cast: () => Cast2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/ballot.ts
var Cast2 = observe({ watch: ["form:ballot"] }, (d) => {
  const r = d.get("form:ballot");
  const choice = r?.status === "answered" ? r.answer?.value?.choice : void 0;
  return choice && { event: choice, assign: { vote: choice } };
});

// process:__entry__.ts
var triggers = { ...ballot_exports2 };
var handlers = { "main": { ...ballot_exports } };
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
