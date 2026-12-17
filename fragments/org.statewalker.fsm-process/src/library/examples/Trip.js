var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/trip.ts
var trip_exports = {};
__export(trip_exports, {
  Confirm: () => Confirm,
  Plan: () => Plan
});
function Plan(ctx) {
  const parameters = { destination: ctx.variables.destination };
  ctx.spawn("travel", { process: "Travel", parameters });
  ctx.spawn("stay", { process: "Stay", parameters });
}
function Confirm(ctx) {
  const { destination, booking } = ctx.variables;
  if (!booking) return;
  ctx.form("ok", {
    message: `Book ${booking.travel} travel and a ${booking.stay} in ${destination}?`
  });
}

// process:triggers/trip.ts
var trip_exports2 = {};
__export(trip_exports2, {
  Confirm: () => Confirm2,
  Plan: () => Plan2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/trip.ts
var Plan2 = observe({ watch: ["child:*"] }, (d) => {
  const kids = d.list("child:").map((c) => d.get(`child:${c.name}`));
  const travel = kids.find((k) => k.process === "Travel" && k.status === "completed");
  const stay = kids.find((k) => k.process === "Stay" && k.status === "completed");
  return travel && stay ? { event: "planned", assign: { booking: { travel: travel.event, stay: stay.event } } } : void 0;
});
var Confirm2 = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok");
  const decision = r?.status === "answered" ? r.answer?.value?.decision : void 0;
  return decision && { event: decision, assign: { decision } };
});

// process:__entry__.ts
var triggers = { ...trip_exports2 };
var handlers = { "main": { ...trip_exports } };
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
