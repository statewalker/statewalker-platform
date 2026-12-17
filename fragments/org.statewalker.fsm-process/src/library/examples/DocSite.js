var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// process:handlers/main/site.ts
var site_exports = {};
__export(site_exports, {
  Approve: () => Approve,
  Assemble: () => Assemble,
  CheckLinks: () => CheckLinks,
  Revise: () => Revise,
  Sections: () => Sections
});

// process:lib/site.ts
var TOPICS = ["architecture", "how-to", "tutorial", "commands", "agents"];
function readToc(value) {
  if (!Array.isArray(value)) return { problem: "toc is not a list" };
  if (value.length < 8 || value.length > 10) {
    return { problem: `toc has ${value.length} sections; it needs 8 to 10` };
  }
  const seen = /* @__PURE__ */ new Set();
  for (const [i, item] of value.entries()) {
    const it = item;
    if (!it || typeof it !== "object") return { problem: `toc[${i}] is not an object` };
    for (const key of ["id", "title", "topic", "prompt"]) {
      if (typeof it[key] !== "string" || !it[key])
        return { problem: `toc[${i}].${key} is missing` };
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(it.id) || it.id === "index") {
      return { problem: `toc[${i}].id "${it.id}" is not a lowercase slug other than "index"` };
    }
    if (seen.has(it.id)) return { problem: `toc[${i}].id "${it.id}" is used twice` };
    seen.add(it.id);
    if (!TOPICS.includes(it.topic)) {
      return { problem: `toc[${i}].topic "${it.topic}" is not one of ${TOPICS.join(", ")}` };
    }
  }
  for (const topic of TOPICS) {
    if (!value.some((it) => it.topic === topic)) {
      return { problem: `no section covers the topic "${topic}"` };
    }
  }
  return { toc: value };
}
var pagePath = (id) => `site/${id}.md`;
var sharedPath = (id, ext) => `sections/${id}.${ext}`;
function slug(heading) {
  return heading.trim().toLowerCase().replace(/[`*_~]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s/g, "-");
}
function anchorsOf(text) {
  const out = /* @__PURE__ */ new Set();
  const counts = /* @__PURE__ */ new Map();
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const m = !fenced && /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const base = slug(m[1]);
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}
function linksOf(text) {
  const out = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const bare = line.replace(/`[^`]*`/g, "");
    for (const m of bare.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) out.push(m[1]);
  }
  return out;
}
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
function checkLinks(pages, known) {
  const anchors = new Map(Object.entries(pages).map(([name, text]) => [name, anchorsOf(text)]));
  const broken = [];
  let checked = 0;
  for (const [page, text] of Object.entries(pages)) {
    for (const link of linksOf(text)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
      checked++;
      const [file, anchor] = link.split("#", 2);
      const target = file ? file.replace(/^\.\//, "") : page;
      if (!anchors.has(target)) {
        broken.push({ page, link, why: `no page ${target}` });
      } else if (anchor && !anchors.get(target)?.has(anchor)) {
        broken.push({ page, link, why: `${target} has no heading #${anchor}` });
      }
    }
    for (const cited of sourcesOf(text)) {
      checked++;
      if (!known.has(cited)) broken.push({ page, link: cited, why: "not a file the agents saw" });
    }
  }
  return { checked, broken };
}

// process:handlers/main/site.ts
var contentsOf = (toc) => toc.map(({ id, title }) => ({ id, title }));
function Sections(ctx) {
  const { toc = [], source, project } = ctx.variables;
  for (const section of toc) {
    ctx.spawn(`section-${section.id}`, {
      process: "DocSection",
      parameters: { section, source, project, contents: contentsOf(toc) }
    });
  }
}
async function Revise(ctx) {
  const { toc = [], toRevise = [], round = 1, source, project } = ctx.variables;
  for (const { id, reason } of toRevise) {
    const section = toc.find((s) => s.id === id);
    if (!section) continue;
    const previous = (await ctx.shared.read(sharedPath(id, "md")))?.content;
    ctx.spawn(`revise-${round}-${id}`, {
      process: "DocSection",
      parameters: {
        section,
        source,
        project,
        contents: contentsOf(toc),
        reason,
        ...previous ? { previous } : {}
      }
    });
  }
}
async function Assemble(ctx) {
  const toc = ctx.variables.toc ?? [];
  for (const { id, title } of toc) {
    const shared = await ctx.shared.read(sharedPath(id, "md"));
    const text = shared?.content ?? `# ${title}

_This section was skipped._
`;
    if (await ctx.files.read(pagePath(id)) !== text) await ctx.files.write(pagePath(id), text);
  }
  ctx.variables.pages = toc.map(({ id, title }) => ({ id, title, path: pagePath(id) }));
}
async function CheckLinks(ctx) {
  const toc = ctx.variables.toc ?? [];
  const pages = {};
  const known = new Set(ctx.variables.inventory ?? []);
  pages["index.md"] = await ctx.files.read("site/index.md") ?? "";
  for (const { id } of toc) {
    pages[`${id}.md`] = await ctx.files.read(pagePath(id)) ?? "";
    const meta = (await ctx.shared.read(sharedPath(id, "json")))?.content;
    for (const path of meta ? JSON.parse(meta).sources ?? [] : []) known.add(path);
  }
  ctx.variables.links = checkLinks(pages, known);
}
function Approve(ctx) {
  ctx.form("publish", {
    message: `Publish the ${ctx.variables.project} documentation site?`,
    display: { kind: "file", path: "site/index.md", label: "The overview page" }
  });
}

// process:scripted/site.ts
var site_exports2 = {};
__export(site_exports2, {
  Overview: () => Overview,
  Plan: () => Plan,
  Review: () => Review
});

// process:lib/demo.ts
var DEMO_TOC = [
  {
    id: "architecture",
    title: "Architecture overview",
    topic: "architecture",
    prompt: "Explain the layers of the library and how they depend on each other. Start from ARCHITECTURE.md."
  },
  {
    id: "storage",
    title: "Objects and storage",
    topic: "architecture",
    prompt: "Explain how objects, packs and refs are stored. Read docs/storage.md."
  },
  {
    id: "howto-commit",
    title: "How to commit and branch",
    topic: "how-to",
    prompt: "Show how to stage files, commit and create a branch. Read README.md."
  },
  {
    id: "howto-sync",
    title: "How to sync with a remote",
    topic: "how-to",
    prompt: "Show how to fetch from and push to a remote. Read docs/transport.md."
  },
  {
    id: "tutorial-first-repo",
    title: "Tutorial: your first repository",
    topic: "tutorial",
    prompt: "Walk from an empty folder to a first commit, step by step. Read README.md."
  },
  {
    id: "tutorial-browser",
    title: "Tutorial: a repository in the browser",
    topic: "tutorial",
    prompt: "Walk through running a repository in a browser tab on OPFS. Read docs/browser.md."
  },
  {
    id: "commands",
    title: "Command reference",
    topic: "commands",
    prompt: "List the commands and scripts with their options. Read package.json and the CLI's README."
  },
  {
    id: "agents",
    title: "Using it with agents",
    topic: "agents",
    prompt: "Explain the agent instructions and how an agent works in the repository. Read CLAUDE.md."
  }
];
var DEMO_INVENTORY = [
  "README.md",
  "ARCHITECTURE.md",
  "CLAUDE.md",
  "package.json",
  "docs/storage.md"
];
function demoOverview(project, pages) {
  return [
    `# ${project}`,
    "",
    `${project} is a version-control library that runs wherever JavaScript does. These pages`,
    "explain how it is built, walk through its common tasks, and list its commands.",
    "",
    "## Contents",
    "",
    ...pages.map((p) => `- [${p.title}](${p.id}.md)`),
    "",
    "## Where to start",
    "",
    `- A newcomer: [${pages[0]?.title}](${pages[0]?.id}.md), then the tutorials.`,
    ""
  ].join("\n");
}
function demoReview(broken) {
  const ids = [...new Set(broken.map((b) => b.page.replace(/\.md$/, "")))].filter(
    (id) => id !== "index"
  );
  const sendBack = ids.map((id) => ({
    id,
    reason: broken.filter((b) => b.page === `${id}.md`).map((b) => `The link ${b.link} is broken (${b.why}): link the page itself.`).join(" ")
  }));
  const review = [
    "## Terminology",
    "",
    "- Consistent: “repository”, “commit” and “ref” mean the same on every page.",
    "",
    "## Links",
    "",
    ...broken.length ? broken.map((b) => `- ${b.page}: ${b.link} (${b.why})`) : ["- None broken."],
    ""
  ].join("\n");
  return { review, sendBack };
}

// process:scripted/site.ts
var bytes = (text) => [new TextEncoder().encode(text)];
function Plan() {
  return {
    outputs: { toc: DEMO_TOC, inventory: DEMO_INVENTORY },
    summary: `A table of contents of ${DEMO_TOC.length} sections.`
  };
}
async function Overview(call) {
  const pages = call.inputs.pages ?? [];
  await call.files.write("/site/index.md", bytes(demoOverview(String(call.inputs.project), pages)));
  return { outputs: {}, summary: "The overview links every page." };
}
function Review(call) {
  const links = call.inputs.links;
  const { review, sendBack } = demoReview(links?.broken ?? []);
  return {
    outputs: { review, sendBack },
    summary: sendBack.length ? `${sendBack.length} section(s) sent back.` : "Coherent."
  };
}

// process:triggers/site.ts
var site_exports3 = {};
__export(site_exports3, {
  Approve: () => Approve2,
  Assemble: () => Assemble2,
  CheckLinks: () => CheckLinks2,
  Overview: () => Overview2,
  Plan: () => Plan2,
  Review: () => Review2,
  Revise: () => Revise2,
  Sections: () => Sections2
});

// fsm-process-triggers:@statewalker/fsm.process/triggers
var observe = (function observe2(options, fn) {
  return {
    watch: options.watch.slice(),
    observe: fn
  };
});

// process:triggers/site.ts
var Plan2 = observe({ watch: ["var:toc", "var:inventory"] }, (d) => {
  const read = readToc(d.get("var:toc"));
  if ("problem" in read) return { event: "replan", facts: { reason: read.problem } };
  return Array.isArray(d.get("var:inventory")) ? "planned" : { event: "replan", facts: { reason: "inventory is not a list of paths" } };
});
function ends(d, ids, key) {
  const out = {};
  for (const id of ids) {
    const job = d.get(`job:${key(id)}`);
    if (!job || job.status === "pending" || job.status === "blocked") return void 0;
    out[id] = job.status === "done" ? job.outcome?.event ?? job.status : job.status;
  }
  return out;
}
var Sections2 = observe({ watch: ["job:*", "var:toc"] }, (d) => {
  const toc = d.get("var:toc") ?? [];
  const written = ends(
    d,
    toc.map((s) => s.id),
    (id) => `section-${id}`
  );
  return written && { event: "written", assign: { written } };
});
var Assemble2 = observe(
  { watch: ["var:pages"] },
  (d) => d.get("var:pages") ? "assembled" : void 0
);
var Overview2 = observe(
  { watch: ["file:/site/index.md"] },
  (d) => d.get("file:/site/index.md") ? "overviewed" : void 0
);
var CheckLinks2 = observe(
  { watch: ["var:links"] },
  (d) => d.get("var:links") ? "checked" : void 0
);
var Review2 = observe({ watch: ["var:review", "var:sendBack", "var:round"] }, (d) => {
  if (typeof d.get("var:review") !== "string") return void 0;
  const sendBack = d.get("var:sendBack");
  const round = d.get("var:round") ?? 0;
  const items = Array.isArray(sendBack) ? sendBack.filter(
    (s) => typeof s?.id === "string" && typeof s.reason === "string"
  ) : [];
  if (!items.length || round >= 1) return "coherent";
  return {
    event: "revise",
    facts: { reason: items.map((s) => `${s.id}: ${s.reason}`).join("\n") },
    assign: { round: round + 1, toRevise: items }
  };
});
var Revise2 = observe({ watch: ["job:*", "var:toRevise", "var:round"] }, (d) => {
  const items = d.get("var:toRevise") ?? [];
  const round = d.get("var:round");
  const revised = ends(
    d,
    items.map((s) => s.id),
    (id) => `revise-${round}-${id}`
  );
  return revised && { event: "revised", assign: { revised } };
});
var Approve2 = observe({ watch: ["form:publish"] }, (d) => {
  const r = d.get("form:publish");
  const value = r?.status === "answered" ? r.answer?.value : void 0;
  if (!value) return void 0;
  return value.decision === "approve" ? { event: "approve", assign: { decision: value } } : {
    event: "reject",
    facts: { reason: value.comment ?? "No reason given." },
    assign: { decision: value }
  };
});

// process:__entry__.ts
var triggers = { ...site_exports3 };
var handlers = { "main": { ...site_exports } };
var exits = {};
var cleanups = {};
var scripted = { ...site_exports2 };
export {
  cleanups,
  exits,
  handlers,
  scripted,
  triggers
};
