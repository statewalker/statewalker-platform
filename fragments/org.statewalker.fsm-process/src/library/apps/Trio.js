var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/trio.ts
var trio_exports = {};
__export(trio_exports, {
  Spread: () => Spread
});
var ITEMS = 3;
function Spread(ctx) {
  for (let i = 0; i < ITEMS; i++) ctx.spawn(`item${i}`, { process: "Item" });
}

// process:triggers/trio.ts
var trio_exports2 = {};
__export(trio_exports2, {
  Spread: () => Spread2
});
var Spread2 = { watch: [], observe: () => void 0 };

// process:__entry__.ts
var triggers = { ...trio_exports2 };
var handlers = { "main": { ...trio_exports } };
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
