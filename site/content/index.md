---
title: Applications composed from fragments, where the work already is
description: "The StateWalker Platform composes applications at run time from fragments that work together, for people and AI agents alike, on Durable Objects: the same code in a browser tab, on a server, in a mesh of peers and in the cloud."
agentSummary: "The StateWalker Platform composes applications at run time from fragments: small packages, each with its commands, views and storage, that share one app runtime. A command is written once and serves people (a view), programs (the JSON API) and AI agents (MCP). It runs on Durable Objects, the same code in a browser tab (CellB), on a server (Node, CellB or workerd), in an HTTPeers mesh of peers and in the cloud (Cloudflare or self-hosted workerd). Start with Why, Architecture, Runs everywhere and Elements."
kind: landing
tagline: "An application on the StateWalker Platform is a list of <strong>fragments</strong>: small features, each with its commands, its views and its storage. The platform loads them at run time, joins them, and runs them on Durable Objects, in a browser tab, on a server, in a mesh of peers or in the cloud."
cta: { text: Why fragments, link: /why/ }
links:
  - { text: Architecture, link: /architecture/ }
  - { text: GitHub, link: "https://github.com/statewalker/statewalker-platform" }
---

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
<a class="swp-card swp-card--link" href="/architecture/"><span class="swp-card-title">Architecture</span><span>Durable Objects as capabilities, RPC and persistence.</span></a>
<a class="swp-card swp-card--link" href="/runs-everywhere/"><span class="swp-card-title">Runs everywhere</span><span>The browser, a server, a mesh of peers, the cloud.</span></a>
<a class="swp-card swp-card--link" href="/elements/"><span class="swp-card-title">Elements</span><span>Fragments, commands, projects, views and how they talk.</span></a>
</div>
