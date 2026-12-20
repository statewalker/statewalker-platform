---
title: "One isomorphic environment for rich applications: features come to your context"
description: "The StateWalker Platform is an isomorphic execution environment for rich applications. Features arrive as fragments into the workspace where your context already is, for people and AI agents alike, on isolated Durable Objects that scale: the same code in a browser tab, on a server, in a mesh of peers and in the cloud."
agentSummary: "The StateWalker Platform is an isomorphic execution environment for rich applications: the same code runs in a browser tab (CellB), on a server (Node, Bun, CellB or workerd), in an HTTPeers mesh of peers and in the cloud (Cloudflare or self-hosted workerd). Features come to the context: an application is a list of fragments, small packages loaded at run time into one workspace (the app runtime) that holds the projects, files, data and members, so people and AI agents never move their context from one application to another. A command is written once and serves people (a view), programs (the JSON API) and AI agents (MCP) under the same access. Each fragment keeps its data in a Durable Object of its own: isolated, asleep when idle, spread over machines. Start with The parts and how they talk, Why, Architecture, Runs everywhere and Elements."
kind: landing
tagline: "The StateWalker Platform is an isomorphic execution environment for rich applications: the same code runs in a browser tab, on a server, in a mesh of peers and in the cloud. Features arrive as <strong>fragments</strong> in the workspace where your projects, files and people already are, so neither people nor AI agents move their context from one application to another."
cta: { text: Why fragments, link: /why/ }
links:
  - { text: How it fits together, link: /parts/ }
  - { text: Architecture, link: /architecture/ }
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
<div class="swp-card"><p class="swp-card-title">Your context stays</p><p>Projects, files, data and members live in one workspace. Notes, a wiki, a build, a chat or your own fragment come to them, at run time, without an export or an import.</p></div>
<div class="swp-card"><p class="swp-card-title">People and AI, one surface</p><p>A command written once is a button for people, a tool for an AI agent and an MCP call, under the same access. An agent never gets more than the person it acts for.</p></div>
<div class="swp-card"><p class="swp-card-title">Isolated by design</p><p>Each fragment keeps its data in a Durable Object of its own, per user and application, reached only through its typed adapters. One fragment can't read another's storage.</p></div>
<div class="swp-card"><p class="swp-card-title">Scales object by object</p><p>Every runtime, fragment and run is an object that sleeps when idle and wakes on the next call, so the work spreads over machines instead of piling on one server.</p></div>
<div class="swp-card"><p class="swp-card-title">Isomorphic</p><p>The same code runs in a browser tab, on a server (Node, Bun, workerd), in a mesh of peers and on Cloudflare. Each application's scenario runs on the hosts it targets.</p></div>
</div>

<p><a href="/parts/">How the parts work: server parts, adapters, views, commands and Workflows, with the detailed diagrams →</a></p>

<p class="swp-eyebrow">A fragment, as it is on main</p>

## One command, for a button, a menu, an agent and MCP

This is the public contract of `org.statewalker.hello`, the fragment the template application
starts from. `Greet` is one command. The Hello view's button calls it, the menu calls it, and an
AI agent or an MCP client calls the same command, under the same access check.

```ts src="fragments/org.statewalker.hello/src/api.ts"
```

<p class="swp-eyebrow">What the platform does</p>

## The fragments write the feature, the platform does the rest

<div class="swp-cards">
<div class="swp-card"><p class="swp-card-title">Composed at run time</p><p>An application is a list of fragments. Each one contributes commands, views, settings and menus to a registry, and finds the others through typed tokens, not imports.</p></div>
<div class="swp-card"><p class="swp-card-title">People and agents, one surface</p><p>A command exposed to agents is a tool in the assistant and on the runtime's MCP server. Agents get no more access than the user they act for.</p></div>
<div class="swp-card"><p class="swp-card-title">Durable Objects underneath</p><p>The runtime, each fragment's instance and each profile are Durable Objects: storage, RPC and alarms come with them, on every host.</p></div>
<div class="swp-card"><p class="swp-card-title">Runs everywhere</p><p>The same Worker runs in Node, in workerd, on Cloudflare, and on CellB on Node, on Bun or in a browser tab. Each application's scenario runs on the hosts it targets.</p></div>
</div>

<p class="swp-eyebrow">Read on</p>

<div class="swp-cards">
<a class="swp-card swp-card--link" href="/why/"><span class="swp-card-title">Why</span><span>From applications to features: the fragments come to the context.</span></a>
<a class="swp-card swp-card--link" href="/parts/"><span class="swp-card-title">The parts</span><span>Server parts, adapters, views, commands, Workflows: who calls whom.</span></a>
<a class="swp-card swp-card--link" href="/architecture/"><span class="swp-card-title">Architecture</span><span>Durable Objects as capabilities, RPC and persistence.</span></a>
<a class="swp-card swp-card--link" href="/runs-everywhere/"><span class="swp-card-title">Runs everywhere</span><span>The browser, a server, a mesh of peers, the cloud.</span></a>
<a class="swp-card swp-card--link" href="/elements/"><span class="swp-card-title">Elements</span><span>Fragments, commands, projects, views and how they talk.</span></a>
</div>
