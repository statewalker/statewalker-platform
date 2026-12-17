var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/poll.ts
var poll_exports = {};
__export(poll_exports, {
  Ask: () => Ask,
  Poll: () => Poll
});
function Ask(ctx) {
  ctx.form("setup");
}
function Poll(ctx) {
  const poll = ctx.variables.poll;
  if (!poll) return;
  const voters = poll.voters.split(",").map((v) => v.trim()).filter(Boolean);
  voters.forEach((voter, i) => {
    ctx.spawn(`ballot-${i + 1}`, {
      process: "Ballot",
      parameters: { voter, question: poll.question }
    });
  });
}

// process:triggers/poll.ts
var poll_exports2 = {};
__export(poll_exports2, {
  Ask: () => Ask2,
  Poll: () => Poll2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/poll.ts
var Ask2 = observe({ watch: ["form:setup"] }, (d) => {
  const r = d.get("form:setup");
  return r?.status === "answered" && r.answer?.value ? { event: "asked", assign: { poll: r.answer.value } } : void 0;
});
var Poll2 = observe({ watch: ["child:*", "var:poll"] }, (d) => {
  const poll = d.get("var:poll");
  const expected = (poll?.voters ?? "").split(",").filter((v) => v.trim()).length;
  const kids = d.list("child:").map((c) => d.get(`child:${c.name}`));
  if (kids.length < expected || kids.some((k) => k.status === "running")) return void 0;
  const tally = { yes: 0, no: 0, abstain: 0 };
  for (const kid of kids) {
    if (kid.event === "yes" || kid.event === "no" || kid.event === "abstain") tally[kid.event]++;
  }
  return { event: tally.yes > tally.no ? "carried" : "rejected", assign: { tally } };
});

// process:__entry__.ts
var triggers = { ...poll_exports2 };
var handlers = { "main": { ...poll_exports } };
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
