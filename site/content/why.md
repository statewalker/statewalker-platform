---
title: Why
description: "What the StateWalker Platform is for: rich applications composed at run time from fragments that work together, built for people and AI agents from the start."
agentSummary: "The goal: rich applications composed at run time from fragments that work together, built for people and AI agents from the start. The shift is from applications to features: people and agents no longer carry their context from app to app; the fragments come to the context. An application is a list of fragments (data, not code) loaded into one app runtime, where all of them share the same workspace, projects, files and access rules; adding a feature is adding a fragment. A command is written once and reached by a person through a view, by a program through the JSON API and by an agent through MCP, with one access check; an agent acting for a user gets no more access than that user."
---

A person working on a project today opens one application per task: an editor, a notes app, a
chat, a history viewer, a search box. Each has its own copy of the files, its own sign-in and its
own idea of who may do what. The project's context moves from one to the next by hand: copy,
paste, export, upload. An AI agent has it worse: it gets whatever context someone pastes into it.

The StateWalker Platform turns this around. **The features come to the context.** A feature is a
**fragment**: a small package with its commands, its views and its storage. An **application** is
a list of fragments, loaded at run time into one **app runtime**, where they share the same
projects, the same files and the same access rules.

## An application is a list

This is the template application. It runs five fragments. Four come with the platform: its
languages (`system.l10n`), its workbench (`system.workbench`), background jobs (`system.jobs`) and
members (`system.members`). The fifth, `org.statewalker.hello`, greets people and counts them.

```ts src="apps/template/application.ts"
```

To give it search, version history or an assistant, add those fragments to `fragments`. Nothing
else changes: the new fragment sees the same projects, its commands go through the same access
check, and its views open in the same page.

## People and agents call the same commands

A fragment's command is one function, written once. A person reaches it through a view; a program
through the runtime's JSON API; an AI agent through MCP, the protocol agents use for tools. The
access check is the same for all three, and an agent acting for a user gets no more access than
that user.

The template application runs below, in this tab: its app runtime, the hello fragment's instance
and alice's profile, all on the platform's own code. Each line of the table greets in a different way.

```js cell
import { startTabHost } from "@site/lib/tab-host.ts";
import { Greet, ShowHello } from "@statewalker/fragment.hello/api";

const host = await startTabHost();
const RT = "alice/template";
await host.api("runtime", RT, "create", {
  id: RT,
  owner: "alice",
  application: "org.statewalker.app.template",
});
```

<div class="swp-live" style="--swp-live: 10rem; --swp-live-phone: 17rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show three greetings, by a person, a program and an agent, counted 1, 2 and 3.</p></noscript>

```js cell
// 1. A person: the Hello view, as a page tab holds it. A name is typed, Greet pressed.
import { MCP_META, mcpHeaders } from "@site/lib/demos/hello-exchanges.ts";
import { Subscriber } from "@statewalker/core.host/testing";

const tab = new Subscriber("tab", await host.connect(RT));
const { surfaceId } = await host.api("runtime", RT, "run", ShowHello.id, {});
await tab.until(() => tab.model(surfaceId)?.labels);
await tab.write(surfaceId, "/name", "Ada");
await tab.act(surfaceId, "greet");
await tab.until(() => tab.model(surfaceId).message);
const { message, count } = tab.model(surfaceId);

// 2. A program: the JSON API, `api/run` with the command's id.
const program = await host.api("runtime", RT, "run", Greet.id, { name: "Bob" });

// 3. An agent: MCP's tools/call, the command as a tool (MCP 2026-07-28: the request carries its
// protocol version in `_meta` and its method and tool in headers).
const params = { name: "org_statewalker_hello__greet", arguments: { name: "Grace" } };
const agent = await host.request(
  `/runtimes/${RT}/mcp`,
  { jsonrpc: "2.0", id: 1, method: "tools/call", params: { ...params, _meta: MCP_META } },
  "alice",
  mcpHeaders("tools/call", params),
);

const answer = JSON.parse(agent.json.result.content[0].text);

display(html`<table>
  <thead><tr><th>Who</th><th>Through</th><th>Greeting</th><th>Count</th></tr></thead>
  <tbody>
    <tr><td>a person</td><td>the Hello view</td><td>${message}</td><td>${count}</td></tr>
    <tr><td>a program</td><td><code>api/run</code></td><td>${program.message}</td><td>${program.count}</td></tr>
    <tr><td>an agent</td><td>MCP <code>tools/call</code></td><td>${answer.message}</td><td>${answer.count}</td></tr>
  </tbody>
</table>`);
```

</div>

This ran when the page loaded. The count goes up by one on each line: one command, one server part, three callers. The command
is declared once, in the fragment's contract. Its `expose` list makes it a tool for agents and MCP;
its `input` is the JSON Schema the tool shows them:

```ts src="fragments/org.statewalker.hello/src/api.ts"
```

## Add a feature while it runs

Below is the same template application in an app runtime of its own, on CellB in this tab, with two
more fragments in its catalog that it does not start with. Add one: the runtime loads it, its
commands join the ones it answers, and its view opens beside Hello's. Use it, then remove it: its
commands and its view go, and the rest keeps running. Its data stays: add it again and the count is
where you left it, until you reload this page. The list under the views is what the runtime itself
says it runs. In the Hello view, **Greet later** greets after 10 seconds: watch the count.

<div class="swp-live" style="--swp-live: 23rem; --swp-live-phone: 30rem">
<p class="swp-live-wait" role="status">Starting the platform in this tab…</p>
<noscript><p>This example runs in your browser and needs JavaScript. It would show the Hello view, and buttons that add and remove two fragments.</p></noscript>

```js cell
import { composition } from "@site/lib/demos/composition.tsx";

display(await composition());
```

</div>

## Why this shape

- A project can ask for the fragments it needs; the owner decides.
- A fragment holds its feature's logic and nothing else. Hosting, routing, storage, access,
  settings, languages and sending views to the page are the platform's
  ([Architecture](/architecture/)).
- Your data stays in your workspace. A feature never needs its own copy of it.
- The same code runs in a browser tab, on a server, between peers and in the cloud
  ([Runs everywhere](/runs-everywhere/)).

Next: [the parts and how they talk](/parts/).
