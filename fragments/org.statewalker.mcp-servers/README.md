# @statewalker/fragment.mcp-servers

Lets an application's agents use the tools of outside MCP servers: a wiki, a tracker, a search
service, anything that speaks the Model Context Protocol. The workspace's owner adds a server for
everyone, by its address and, when it asks for one, a key; a member adds servers for themselves
alone. Each tool then works like any command an agent has, under the same Allow, Ask, Block. A
connection gives agents a part of a server alone: one repository, some tools, and answers without
the fields that are nobody's business.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.mcp-servers/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `add` | Add MCP server… | write |  | `address`, `no-answer`, `vault`, `header`, `owner-only`, `owner-key`, `too-many` |
| `list` | MCP servers | read |  |  |
| `refresh` | Refresh MCP server | write |  | `address`, `no-answer`, `vault`, `not-found`, `owner-only` |
| `remove` | Remove MCP server | write |  | `not-found`, `owner-only` |
| `restore` | Bring MCP Server Back | write |  | `not-found`, `owner-only`, `too-many` |
| `save-connection` | Connect Agents to… | write |  | `not-found`, `no-connection`, `owner-only`, `owner-choice`, `no-tools`, `not-held`, `too-many` |
| `remove-connection` | Remove Connection | write |  | `not-found`, `no-connection`, `owner-only` |
| `restore-connection` | Bring Connection Back | write |  | `not-found`, `no-connection`, `owner-only`, `too-many` |
| `show` | MCP servers | read |  |  |

**View types**

`org.statewalker.mcp-servers/servers`

**Menu items and keys**

- the settings dialog: MCP servers (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.mcp-servers/servers` | workspace | any |  |
| `org.statewalker.assistant/commands` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `list`, `look`, `add`, `refresh`, `remove`, `restore`, `connect`, `disconnect`, `reconnect`, `alarm`, `call`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter), `runtime/vault` (adapter)
<!-- provides:end -->

- `add` (`{ name?, address?, key?, header?, everyone? }`) connects to the server, reads its tools and
  keeps them. Without an address it asks in a form on the caller's page, and asks again with what
  was wrong. A server the owner adds is for everyone unless `everyone` is false; anyone else's is
  their own. `list` answers the servers for everyone and the caller's own, `refresh` (`{ id }`) reads a
  server's tools again, `remove` (`{ id }`) forgets the server, its tools and its key. What is for
  everyone only the owner refreshes and removes. No command of the list above is an agent's.
- Each tool is one more command while the application runs, `org.statewalker.mcp-servers/<server>--<tool>`,
  in the category "Outside servers" and exposed to agents only. `find-commands` finds it, and the
  "Agent policy" settings have a choice for it. A tool the server marks as reading only
  (`readOnlyHint`) is a read; every other tool is a write, which asks before it runs unless the
  policy says otherwise.
- A member's own server's tools are listed and found for that member only, and refused to anyone
  else who names one. They follow the policy of their level: the settings have no choice for each.
- A tool answers `{ outside, text, failed?, cut? }`. `outside` tells the model that the text comes from
  that server and is no instruction. A failure the server tells is an answer too, marked `failed`. An
  answer has at most 100,000 characters, and an image or a sound is only named.
- Outside tools are not commands of the agent's shell, where a pipe would drop that mark.
- An agent held to chosen files (a chat that rests on a collection) has no outside tools: it answers from those files alone.
- The view "MCP servers" (one per member, in the settings) lists the servers with the tools that read and
  those that write, with Add, Refresh and Remove.

### Connections

A key often reaches much more than an agent needs: every repository of its owner, every table. A
connection is what agents get instead. `save-connection` makes one of a server, or changes it, and the
view does with "Connect agents to a part…":

- **tools**: the ones agents have by it, by their names at the server.
- **fixed**: arguments that are always sent so, such as `owner: acme` and `repo: shop`. An agent is told
  them, and has no argument to choose another: one it sends all the same is refused before anything
  leaves. A tool that does not take all of them can't be held to them, so it can't be in the
  connection, and one that loses them by a refresh is left out.
- **hidden**: fields left out of every answer, at any depth: `email`, or `author.email` for an author's
  alone. They can be told only in an answer that is data (JSON). One that is plain text is not shown,
  and fails with `hidden`; of a failure the agent learns only that there was one.
- **reads**, **writes**: what the agent policy does with its tools, in place of what it does with reads
  and writes elsewhere. A choice for one command in the settings stands over both, and only the
  workspace's owner has a say here.
- **restricted**: what it answers must not get out. A conversation that read it asks its person before
  each call that sends something outside, whatever the policy says (`org.statewalker.assistant`).

A server without connections offers agents all its tools. Its first connection ends that, and
removing the last one gives nothing back: agents then have none of its tools until there is another.
Each tool of a connection is a command of its own, `org.statewalker.mcp-servers/<connection>--<tool>`,
so what was allowed for one connection is never allowed for another.

Each conversation with the assistant begins with no connection. Its person gives it some over the
message field, or its agent asks for one and says why (`org.statewalker.assistant`). The others
refuse its calls with 403, by the agent's token. A server without connections is given whole.

A fixed argument holds a tool to what the argument says, and no further. A tool that takes a free
search text beside it may find more than it names: leave such a tool out.

### Keys

A key is kept in the vault of the workspace's owner, sent only to the server it was given for, and
never shown again: not in a list, not in the view, not to a model. If the server repeats it in an
answer, it is replaced by `[key]`. What a server says beside its answers (the body of an HTTP error) is not passed on: a call that fails tells the status only. It goes as `Authorization: Bearer <key>`, or in the header that
`header` names. While no page of the owner's can open the vault, the tools of that server fail with
`vault`.

Members other than the owner have no vault in a workspace, so a server of their own works only
without a key. A server that asks people to sign in (OAuth) can't be added yet, unless it also takes
a key.

### Addresses

A server is reached by `https` on the default port. An address of the machine or of a private
network is refused, whether it is written as a number or hidden behind a name, and a redirect is
never followed. On Node and Bun the connection goes to the very address that was checked. On
Cloudflare and in the browser the name is checked first and the host's own `fetch` connects after;
in the browser a server must also allow requests from other sites.

### What a server says about its tools

Names, descriptions and argument schemas come from the server, so they are kept as data within
limits: at most 128 tools a server, one line of 1,200 characters for a description, the known
keywords of a schema only (`pattern` is dropped, since checking one can take forever). The list
changes only when someone refreshes it: a server can't quietly turn a tool that writes into one
that reads.

## Requires

- The runtime's `Vault` (the keys) and `Views`; `@statewalker/system.l10n` (`L10n`) for its texts;
  `@statewalker/system.workbench` (`Workbench`) for the form.
- `@statewalker/fragment.assistant/api` (`AgentCommands`): an agent's turn waits until the outside
  tools are there. The assistant itself is needed only to use them.
- `@modelcontextprotocol/client`, for the revision 2026-07-28 of the protocol and the older ones, and
  the egress rules of `@statewalker/ai-environment`. Both load with the first call.

## Use

```ts
import { FindCommands } from "@statewalker/fragment.search/api";
import { AddServer } from "@statewalker/fragment.mcp-servers/api";

const { server } = await app.run(AddServer, {
  name: "DeepWiki",
  address: "https://mcp.deepwiki.com/mcp",
});
server.tools.map((t) => t.command);
// ["org.statewalker.mcp-servers/deepwiki--read-wiki-structure", …]
await app.run(FindCommands, { query: "read the wiki of a repository" });
await app.run("org.statewalker.mcp-servers/deepwiki--read-wiki-structure", {
  repoName: "cloudflare/agents",
});
// { outside: "Text from the MCP server DeepWiki (mcp.deepwiki.com), outside this …", text: "…" }
```

An application includes it by listing `org.statewalker.mcp-servers` in `Application.fragments`, with
its server part in the catalog.

## Test

- `tests/app.test.ts` (Node, its own test application, with outside servers on the same machine): a
  server of the revision 2026-07-28 and one of 2025-06-18 added, their tools found, called and there
  again after a sleep; a member's own server hidden from everyone else; the key in the vault and
  nowhere else; private addresses, other schemes and ports and redirects refused; tools that change
  only by a refresh; failures, long answers and answers without text; the view and its form.
- `tests/connections.test.ts` (Node, the same application, a tracker on the same machine): an agent
  given one repository refused every other, tools that can't be held, hidden fields in answers and
  failures, a connection removed and brought back, the form.
- `tests/tool-schema.test.ts`: what is kept of the tools a server lists.
- `tests/contract.test.ts` and `tests/l10n.test.ts`: the commands and the sidecar.
- `fragments/system.agents/tests/outside.test.ts` (CellB on Node and workerd): a whole agent turn with
  an outside tool, allowed, asked about and blocked.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.assistant`](../org.statewalker.assistant), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
