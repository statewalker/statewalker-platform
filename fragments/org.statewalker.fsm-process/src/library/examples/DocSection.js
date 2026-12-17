var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/section.ts
var section_exports = {};
__export(section_exports, {
  Check: () => Check,
  Stuck: () => Stuck
});

// process:lib/section.ts
function sourcesOf(text) {
  const at = text.search(/^##\s+Sources\s*$/m);
  if (at < 0) return [];
  const out = [];
  for (const line of text.slice(at).split("\n").slice(1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const m = /^\s*[-*]\s+`([^`]+)`/.exec(line);
    if (m) out.push(m[1].replace(/^\.\//, ""));
  }
  return out;
}
function problemsOf(section, text) {
  const problems = [];
  const first = text.split("\n", 1)[0].trim();
  if (first !== `# ${section.title}`) {
    problems.push(`The first line must be "# ${section.title}", not "${first.slice(0, 80)}".`);
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 150) problems.push(`The section has ${words} words; write at least 300.`);
  if (words > 1500) problems.push(`The section has ${words} words; keep it under 700.`);
  if (!sourcesOf(text).length) problems.push("The section must end with a `## Sources` list.");
  return problems;
}
var sharedPath = (id, ext) => `sections/${id}.${ext}`;

// process:handlers/main/section.ts
async function share(shared, path, content) {
  const now = await shared.read(path);
  if (now?.content === content) return;
  await shared.write(path, content, now ? { version: now.version } : void 0);
}
async function Check(ctx) {
  const section = ctx.variables.section;
  const text = await ctx.files.read("section.md") ?? "";
  const problems = problemsOf(section, text);
  const keep = problems.length === 0 || ctx.visit >= 2;
  if (keep) {
    const sources = [.../* @__PURE__ */ new Set([...ctx.variables.sources ?? [], ...sourcesOf(text)])];
    await share(ctx.shared, sharedPath(section.id, "md"), text);
    await share(
      ctx.shared,
      sharedPath(section.id, "json"),
      JSON.stringify({ id: section.id, title: section.title, sources })
    );
  }
  ctx.variables.check = { problems, shared: keep };
}
function Stuck(ctx) {
  const section = ctx.variables.section;
  ctx.form("recover", { message: `"${section.title}": the agent failed. What now?` });
}

// process:scripted/section.ts
var section_exports2 = {};
__export(section_exports2, {
  Draft: () => Draft,
  Gather: () => Gather
});

// process:lib/demo.ts
var FLAKY_SECTION = "commands";
var BROKEN_LINK_SECTION = "tutorial-first-repo";
var DEMO_SOURCES = ["README.md", "ARCHITECTURE.md"];
var demoNotes = (section) => `- Notes for ${section.id}: ${section.title} rests on README.md and ARCHITECTURE.md.
`;
function demoPage(section, contents, revised) {
  const at = contents.findIndex((c) => c.id === section.id);
  const next = contents[(at + 1) % contents.length];
  const filler = (topic) => Array.from(
    { length: 6 },
    (_, i) => `${i ? "It" : `This page, about ${topic},`} describes one part of the library in plain words, with the commands and files a reader needs, and points to the pages that go deeper.`
  ).join(" ");
  const link = section.id === BROKEN_LINK_SECTION && !revised ? "[the command reference](commands.md#options)" : "[the command reference](commands.md)";
  return [
    `# ${section.title}`,
    "",
    filler(section.topic),
    "",
    "## In practice",
    "",
    filler("practice"),
    "",
    `See ${link} for every option, and [${next.title}](${next.id}.md) next.`,
    "",
    "## Sources",
    "",
    ...DEMO_SOURCES.map((s) => `- \`${s}\``),
    ""
  ].join("\n");
}

// process:scripted/section.ts
function Gather(call) {
  const section = call.inputs.section;
  return {
    outputs: { notes: demoNotes(section), sources: DEMO_SOURCES },
    summary: `Read ${DEMO_SOURCES.length} files.`
  };
}
async function Draft(call) {
  const section = call.inputs.section;
  const retried = call.prompt.includes("## How the previous visit ended");
  if (section.id === FLAKY_SECTION && !retried) {
    throw new Error("the agent stopped before writing section.md (a scripted failure)");
  }
  const contents = call.inputs.contents;
  const text = demoPage(section, contents, typeof call.inputs.reason === "string");
  await call.files.write("/section.md", [new TextEncoder().encode(text)]);
  return { outputs: {}, summary: `Wrote ${section.title}.` };
}

// process:triggers/section.ts
var section_exports3 = {};
__export(section_exports3, {
  Check: () => Check2,
  Draft: () => Draft2,
  Gather: () => Gather2,
  Stuck: () => Stuck2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/section.ts
var Gather2 = observe(
  { watch: ["var:notes", "var:sources"] },
  (d) => typeof d.get("var:notes") === "string" && Array.isArray(d.get("var:sources")) ? "gathered" : void 0
);
var Draft2 = observe(
  { watch: ["file:/section.md"] },
  (d) => d.get("file:/section.md") ? "drafted" : void 0
);
var Check2 = observe({ watch: ["var:check"] }, (d) => {
  const check = d.get("var:check");
  if (!check) return void 0;
  return check.shared ? "written" : { event: "redraft", facts: { reason: check.problems.join("\n") } };
});
var Stuck2 = observe({ watch: ["form:recover"] }, (d) => {
  const r = d.get("form:recover");
  const choice = r?.status === "answered" ? r.answer?.value?.choice : void 0;
  if (choice === "retry") {
    return {
      event: "retry",
      facts: { reason: "A person asked to try the section again." },
      assign: { recovery: choice }
    };
  }
  return choice === "skip" ? { event: "skip", assign: { recovery: choice } } : void 0;
});

// process:__entry__.ts
var triggers = { ...section_exports3 };
var handlers = { "main": { ...section_exports } };
var exits = {};
var cleanups = {};
var scripted = { ...section_exports2 };
export {
  cleanups,
  exits,
  handlers,
  scripted,
  triggers
};
