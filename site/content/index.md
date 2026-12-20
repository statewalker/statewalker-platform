---
title: Applications composed from fragments, where the work already is
description: "The StateWalker Platform composes applications at run time from fragments that work together, for people and AI agents alike, on Durable Objects: the same code in a browser tab, on a server, in a mesh of peers and in the cloud."
agentSummary: "The StateWalker Platform composes applications at run time from fragments: small packages, each with its commands, views and storage, that share one app runtime. A command is written once and serves people (a view), programs (the JSON API) and AI agents (MCP). It runs on Durable Objects, the same code in a browser tab (CellB), on a server (Node, CellB or workerd), in an HTTPeers mesh of peers and in the cloud (Cloudflare or self-hosted workerd). Start with Why, Architecture, Runs everywhere and Elements."
kind: landing
tagline: "An application on the StateWalker Platform is a list of <strong>fragments</strong>: small features, each with its commands, its views and its storage. The platform loads them at run time, joins them, and runs them on Durable Objects, in a browser tab, on a server, in a mesh of peers or in the cloud."
cta: { text: Why fragments, link: /why/ }
links:
  - { text: How it fits together, link: /parts/ }
  - { text: Architecture, link: /architecture/ }
  - { text: GitHub, link: "https://github.com/statewalker/statewalker-platform" }
---

<p class="swp-eyebrow">How it fits together</p>

## The parts and how they talk

Every fragment is built from the same parts. Its **server part**, a Durable Object or a facet,
keeps its data and caches. Its **adapters** are thin typed gateways to that data in the app
runtime. Its **views** hold the state of the user interface and serve it as A2UI to every page and
agent, and its **commands** are one API for people, agents, MCP and programs. Views and commands
use only adapters, and long work runs as **Workflows** the server part starts.

![The parts of a StateWalker application and how they talk: clients reach the edge, then the app runtime, whose view objects and commands use adapters, which call the fragment's server part; the server part reaches its keyed instances and starts Workflows](../../docs/diagrams/overview.svg)

<div class="swp-cards">
<div class="swp-card"><p class="swp-card-title">Server part</p><p>A Durable Object (or a facet) per runtime and fragment: SQLite, key-value, caches, an alarm, keyed instances that spread over machines. Reached only through its own fragment's adapters.</p></div>
<div class="swp-card"><p class="swp-card-title">Adapters</p><p>Typed and mostly stateless, found by token on the workspace, a project or a resource. They carry the caller to the server part and announce typed changes.</p></div>
<div class="swp-card"><p class="swp-card-title">Views and commands</p><p>View objects hold the runtime UI state and send it as A2UI; commands serve a button, a menu, an agent and MCP alike. Both use adapters only.</p></div>
<div class="swp-card"><p class="swp-card-title">Workflows</p><p>Durable steps run by the host's engine: started by the server part as a member's job, calling back into it, resumed after a restart.</p></div>
</div>

<p><a href="/parts/">The parts and how they talk, in detail, with every diagram →</a></p>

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
