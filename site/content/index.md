---
title: "One isomorphic environment for rich applications: features come to your context"
description: "The StateWalker Platform is an isomorphic execution environment for rich applications. Features arrive as fragments into the workspace where your context already is, for people and AI agents alike, on isolated Durable Objects that scale: the same code in a browser tab, on a server, in a mesh of peers and in the cloud."
agentSummary: "The StateWalker Platform is an isomorphic execution environment for rich applications: the same code runs in a browser tab (CellB), on a server (Node, Bun, CellB or workerd), in an HTTPeers mesh of peers and in the cloud (Cloudflare or self-hosted workerd). Features come to the context: an application is a list of fragments, small packages loaded at run time into one workspace (the app runtime) that holds the projects, files, data and members, so people and AI agents never move their context from one application to another. A command is written once and serves people (a view), programs (the JSON API) and AI agents (MCP) under the same access. Each fragment keeps its data in a Durable Object of its own: isolated, asleep when idle, spread over machines. Start with The parts and how they talk, Why, Architecture, Runs everywhere and Elements."
kind: landing
tagline: "The StateWalker Platform is an isomorphic execution environment for rich applications: the same code runs in a browser tab, on a server, in a mesh of peers and in the cloud. Features arrive as <strong>fragments</strong> in the workspace where your projects, files and people already are, so neither people nor AI agents move their context from one application to another."
cta: { text: Why fragments, link: /why/ }
links:
  - { text: Build a fragment, link: /build-a-fragment/ }
  - { text: GitHub, link: "https://github.com/statewalker/statewalker-platform" }
---

<p class="swp-eyebrow">Why it is built this way</p>

## Features come to your context

Most work today is split across applications, and people (and now AI agents) carry their files,
data and decisions from one to the next. Here it goes the other way: the workspace holds the
context, and features join it as fragments. Each fragment brings its views for people and its
commands for agents, and keeps its data apart from the others.

![What the platform gives: people reach the app runtime over A2UI and AI agents over MCP, through the same commands and views; the app runtime, one Durable Object per user and app, holds your context (files, data, settings, members); each fragment provides run-time adapters that call its own Durable Object, with its own storage, over RPC; the same code runs in a browser tab, on a server, in a mesh of peers and on Cloudflare](../../docs/diagrams/benefits.svg)

<div class="swp-cards">
<div class="swp-card"><p class="swp-card-title">Your context stays</p><p>Projects, files, data and members live in one workspace. An application is a list of fragments: notes, a wiki, a build, a chat or your own come to them at run time, without an export or an import.</p></div>
<div class="swp-card"><p class="swp-card-title">People and AI, one surface</p><p>A command written once is a button for people and a tool for AI agents, also over MCP (the protocol agents use for tools), under the same access. An agent never gets more than the person it acts for.</p></div>
<div class="swp-card"><p class="swp-card-title">Isolated by design</p><p>Each fragment keeps its data in a Durable Object of its own (a small named object with its own storage), one per user and application. Only the fragment's own code reaches it, so one fragment can't read another's storage.</p></div>
<div class="swp-card"><p class="swp-card-title">Scales object by object</p><p>Every runtime, fragment and run is an object that sleeps when idle and wakes on the next call, so the work spreads over machines instead of piling on one server.</p></div>
<div class="swp-card"><p class="swp-card-title">Isomorphic</p><p>The same code runs in a browser tab, on a server (Node, Bun, workerd), in a mesh of peers and on Cloudflare. Each application's scenario runs on the hosts it targets.</p></div>
</div>

<p><a href="/parts/">How the parts work: server parts, adapters, views, commands and Workflows, with the detailed diagrams →</a></p>

<p class="swp-eyebrow">A real fragment</p>

## One command, for a button, an agent and MCP

`org.statewalker.hello` is the fragment the template application starts from. `Greet` is one of its
commands. The Hello view's button calls it, and an AI agent or an MCP client calls the same command,
under the same access check. From `fragments/org.statewalker.hello/src/api.ts`:

```ts
const Name = s.string({
  pattern: /\S/,
  maxLength: MAX_NAME,
  description: `Who to greet (1 to ${MAX_NAME} characters)`,
});
// …
const Greeting = s.object({ message: s.string(), count: Count });

/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
export const Greet = command("greet", {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});
```

[The whole contract](https://github.com/statewalker/statewalker-platform/blob/main/fragments/org.statewalker.hello/src/api.ts)
is one file.

## Understand it, then build with it

<div class="swp-cards">
<a class="swp-card swp-card--link" href="/why/"><span class="swp-card-title">Why</span><span>From applications to features, and an application you can change while it runs in your tab.</span></a>
<a class="swp-card swp-card--link" href="/parts/"><span class="swp-card-title">The parts</span><span>Server parts, adapters, views, commands, Workflows: who calls whom.</span></a>
<a class="swp-card swp-card--link" href="/runs-everywhere/"><span class="swp-card-title">Runs everywhere</span><span>The same answers on a server and in this tab. Press Run and compare.</span></a>
<a class="swp-card swp-card--link" href="/build-a-fragment/"><span class="swp-card-title">Build a fragment</span><span>From a copied folder to a tested fragment in an application.</span></a>
<a class="swp-card swp-card--link" href="/guide/"><span class="swp-card-title">Fragment guide</span><span>Every part of a fragment, with diagrams and code.</span></a>
<a class="swp-card swp-card--link" href="/demos/"><span class="swp-card-title">Demos</span><span>What runs in your tab, and ten applications to run yourself.</span></a>
</div>
