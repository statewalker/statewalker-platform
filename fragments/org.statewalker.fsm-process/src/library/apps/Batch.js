var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/batch.ts
var batch_exports = {};
__export(batch_exports, {
  Spread: () => Spread
});
var ITEMS = 120;
function Spread(ctx) {
  for (let i = 0; i < ITEMS; i++) ctx.spawn(`item${i}`, { process: "Item" });
}

// process:triggers/batch.ts
var batch_exports2 = {};
__export(batch_exports2, {
  Spread: () => Spread2
});
var Spread2 = {
  watch: ["children:Spread"],
  observe: (d) => {
    const kids = d.get("children:Spread");
    return kids && kids.total > 0 && kids.waiting + kids.running === 0 ? "done" : void 0;
  }
};

// process:__entry__.ts
var triggers = { ...batch_exports2 };
var handlers = { "main": { ...batch_exports } };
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
