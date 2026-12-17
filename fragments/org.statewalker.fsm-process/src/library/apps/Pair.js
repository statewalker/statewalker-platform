var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/pair.ts
var pair_exports = {};
__export(pair_exports, {
  Both: () => Both
});
function Both(ctx) {
  ctx.spawn("first", { process: "Hello" });
  ctx.spawn("second", { process: "Hello" });
}

// process:triggers/pair.ts
var pair_exports2 = {};
__export(pair_exports2, {
  Both: () => Both2
});
var Both2 = { watch: [], observe: () => void 0 };

// process:__entry__.ts
var triggers = { ...pair_exports2 };
var handlers = { "main": { ...pair_exports } };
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
