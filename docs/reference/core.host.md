---
description: "The runtime's cells, how a command runs, questions to a person, views and jobs."
---

# core.host reference

The detail behind [`@statewalker/core.host`](../../packages/core.host/README.md). The addresses are on [their own page](http-api.md), and so is [loading fragments at run time](run-time-loading.md).

## The cells

Each cell is one Durable Object with its own SQLite storage.

| Cell | Named | Holds |
| --- | --- | --- |
| `RuntimeCell` | `<user>/<name>` | One application of one user: its fragments, mounts, settings, access list, open views, job index |
| `FragmentCell` | `<user>/<name>/<fragment id>`, with `:<key>` for a keyed instance | A fragment's server part and its data |
| `ProfileCell` | `<user>` | What follows a user to all their runtimes: settings, vault, own mounts, list of runtimes, and the public key they sign in with |
| `ArchiveStoreCell` | `host` | Fragments uploaded to the host. Optional |
| `AddressesCell` | `host` | Whose each [public address](http-api.md#public-addresses) is. Optional |

`Env` is how they reach each other: the namespaces `RUNTIME`, `FRAGMENT`, `PROFILE` and, optionally, `STORE` and `ADDRESSES`, and these variables:

| Variable | Meaning |
| --- | --- |
| `AUTH_PUBLIC_KEY` | Checks session tokens |
| `AUTH_SECRET_KEY` | Signs them. Only the edge uses it |
| `AUTH_DEV` | `"1"` allows signing in by name, for development. A build for a deployment does not have it: see [`BuildOptions`](devkit.app.node.md) |
| `AUTH_HOST` | The host people see in their browser's address (`app.example.org`). Without it, people sign in with their key only on `localhost` and `127.0.0.1` |
| `AUTH_INVITES` | `"1"` lets whoever owns a runtime invite new people to the host. Without it, only the host's keepers do, in Settings > People or with `statewalker-invite` |
| `AUTH_SETUP` | `"1"` lets the first visitor of a host where nobody has come yet take a name and [keep the host](http-api.md#the-first-visitor-and-the-keepers). Only for a new host |
| `AUTH_OPEN` | `"1"` lets whoever opens the page [start without an invite](http-api.md#entering-without-an-invite), under a name the host makes. Their code does not run there until a keeper trusts them |
| `AUTH_ARRIVALS` | Who may move an application here from another host, running: `"1"`, everybody who is signed in, visitors included; or names, by commas. Without it, nobody. The host around the Worker takes them: see [Moving to another host](#moving-to-another-host) |
| `PUBLIC_ORIGIN` | The [public addresses](http-api.md#public-addresses) of what is opened to visitors, such as `https://{name}.sites.example.org`. Needs `ADDRESSES`. Without it, nothing can be opened |
| `TRUSTED_PROXIES` | The addresses or networks (`172.64.0.0/13`), by commas, of web servers in front that are not on this machine or its private network. What they say of a visitor's address (`X-Forwarded-For`) is believed. From anybody else it is dropped, and the address of the connection counts |
| `DEBUG_API` | `"1"` opens the debug routes |
| `RUNTIME_REMOVAL_DAYS` | How long a removed runtime can be restored: 0 to 30, 30 by default |

`METHODS` lists what each cell answers, and to whom:

- **public**: over HTTP, through the runtime's checks;
- **edge**: what the edge calls to have a request checked (`entry`, `admit`);
- **internal**: one cell to another;
- **debug**: only with `DEBUG_API`.

Only the runtime has public methods. A profile and a fragment's instance are reached through their runtime.

### Keyed instances

One class serves a fragment's main instance and its keyed ones. A keyed instance registers with the main one before its first call, so the main one can list, delete, export and erase them all. An export of a runtime with its data includes them, and an import returns each to its key.

## How a command runs

The same steps apply to a button, an agent, an HTTP request, an MCP client and a command that runs another:

1. The caller's token is checked: their level, a narrowed token's limits, and whether they can see every URI in the arguments.
2. The input is checked against the command's `input`. A refusal is `invalid-input` with `data.problems`, a list of `{ at, message }` that uses the descriptions in the schema.
3. When it is called as a tool (over MCP, or the `tool` method), the runtime's `AgentGate` may refuse, or ask the person first. A direct `run` with an agent's token does not pass the gate: there, the command must be exposed to agents, and the agent's level and path rules apply.
4. The handler runs.
5. The result is checked against `output`.
6. Anything the caller may not see is removed from the result.

| What happens in the handler | The caller gets |
| --- | --- |
| `fail(Token, code, data)` with a declared code | That code, its message and its data |
| A storage's refusal (`StorageError`), such as a folder the browser protects | `storage-refused` (422), its message the reason, `data.reason` its code |
| Any other error, or a result that does not fit `output` | `internal`. The message names the command and a reference (`data.ref`) that finds the details in the log. The reply to a person who administers the runtime and ran the command themselves (`run`), and their Problems list, tell the error's first line too, without the host's paths, credentials and keys; other members, agents, MCP clients and the command that ran it are not told |
| A failure of a command it ran | The same code if this command declares it too, otherwise `internal` |
| A command of a fragment that was removed | `contribution-removed` |

Messages are texts: a fragment translates its own under `error.<code>`, and a language pack translates the runtime's.

## Questions to a person

A command can ask the person behind the call a question (`scope.ask`). A caller that can show it, such as an MCP client with elicitation, gets the question instead of a result:

1. The call returns `{ asks, state }`.
2. The client shows the question and calls again with `{ answers, state }`.
3. The command runs again from the start, and this time its question is answered.

The state is sealed by the runtime. It belongs to one user, one agent, one tool and one set of arguments, is valid for ten minutes and can be used once, so one approval runs one change. A caller that cannot show questions gets them on the user's page.

## Views

`RuntimeViews`, the view hub, keeps every open view and speaks A2UI to the connections. What a
member's pages keep of the views they draw (`ViewsApi.keepState`) is a view object of that member's
alone, in the runtime's storage: at most 100 of them and 1 MiB, the oldest dropped first.

- One view is one surface, whoever looks at it. A change by one page reaches the others.
- Values the application computes are read-only for a page. Fields are written by the page.
- A member's own view goes only to that member's connections. A connection's own view goes only to that connection, and disappears with it.
- When a member loses their access, or part of it, their open connections that no longer have the right to it are closed.
- After a reconnect, a page keeps the surfaces it had and gets what changed.
- When the runtime wakes, it does not overwrite what a page wrote in the meantime.

## Jobs

The runtime keeps an index of jobs. The fragment's instance keeps each job's own record: who started it, its progress, its log and its result. The index always reads a job back from its instance, and refuses one that the instance never started.

- The person who started a job and the administrators see it and can cancel it. An agent sees its user's jobs and cancels only its own; one held to chosen files sees only its own.
- A cancel sets the job's signal. The running step can stop early, and no other step starts. A job that is only waiting ends at once.
- A job's step that runs in the runtime acts as the job's starter. It fails if they are no longer a member.
- A fragment with jobs of another kind adds them from its `start`. They are named `<fragment>:<id>`, and the same rules about who sees and cancels apply. A source that fails is left out of the list and logged.

### Workflows

`fragmentWorkflowClasses(catalog, Base, …)` makes the classes a Worker exports, one per workflow, and `workflowBindings(catalog, env)` finds their bindings. The identity of an instance (its runtime and fragment) is sealed into its parameters, so no fragment reaches another's.

## Moving to another host

Two questions come before an application moves from one host to another.

`parts`, asked of the runtime by its owner, answers what the application is made of, as plain data another host can be sent:

| Field | What it holds |
| --- | --- |
| `id`, `owner`, `application` | The runtime's address, its owner, and the application with its version |
| `fragments` | Each fragment, its version, and the archive it runs when it came from the host's store |
| `storages` | The kind of storage behind each mount. `profile` marks a mount of the owner's profile, which stays on its host |
| `objects` | The Durable Objects by kind and name: the runtime, and every instance its fragments ever used, keyed ones too |
| `workflows` | The workflow instances they started, jobs or not, by the host's workflow name and instance id |
| `unlisted` | Fragments that keep data in Durable Object classes of their own, which the platform can't name |
| `bytes` | The size of the databases, at least |

`canTake`, asked of the other host at the same address with that answer, says `{ ok, reasons }`. Each reason has a `kind`, a `message` and often a `subject`, and `optional` when the application can go without that part:

| Kind | Why |
| --- | --- |
| `permission` | This person may not bring it |
| `address` | An application is at this address there already, theirs or a teammate's |
| `version` | The application or a fragment is missing there, or older than the one that wrote the data |
| `storage` | Files that stay behind: a folder of this computer or browser, a mount of the person's own, a kind of storage that can't be opened there |
| `objects` | A fragment's data listed under `unlisted` |
| `room` | Not enough free space. A browser, and a server on Node or Bun that names its data directory in `STATEWALKER_DATA`, can tell; other hosts give no such reason |

Asking creates nothing at the address: a host takes no object it already has.

`@statewalker/core.host/moving` is the move itself, between two hosts that run the Worker on CellB, whose `runtime.moves` stops, carries and opens chosen objects. No Durable Object may do that, so the module sits in the host around the Worker. It gets there a `MovingHost`: the Worker's `fetch`, CellB's `moves`, the Worker's objects, and a reader of SQLite files.

Nobody can call a browser tab, so the tab's end, `departures(host, log)`, does every step, in both directions:

| Method | What it does |
| --- | --- |
| `ask`, `askHere` | What the server answers to `canTake`, and what this tab does |
| `move` | Stops the application's objects, sends them, hands them over, and has them opened on the server. Refused, or failed before the hand-over, the application goes on here |
| `take` | Has the server stop the application's objects and send them, then hand them over, and opens them here. Refused, or failed before the hand-over, the application goes on there |
| `state` | Where the application is, if it ever moved. A move that an earlier worker left before the hand-over is undone; while one runs, the application is where it was |
| `resume` | Finishes a move whose last step was not answered. When the server gave the move up meanwhile (it took back what it had lent), the application goes on here |
| `recover` | Puts right what a closed tab left half way, before anything runs |

`arrivals(host, log)` is the server's end. Its `answer` serves `POST /moves/<runtime>/<move id>/<step>` with the person's token, and its `recover` puts right what a stop of the server left half way. Only an owner of the application's address may ask, with a token good for it: never an agent, nor a token revoked on the application before it left. The steps about one application run one at a time, and each can be asked again. A step that arrives after its move was cancelled is refused:

| Step | What it does |
| --- | --- |
| `receive`, `open`, `cancel` | An application that comes: checked and stored, then opened, or forgotten |
| `send`, `hand-over` | An application that a browser takes: stopped and sent to its owner, then given up. Not claimed within two minutes, it goes on here |
| `state` | Who has it, where and since when, for its owner and for who took it |
| `take-back` | Opens the copy the server kept, also when the application was on its way back and never opened. What the browser did since then stays in that browser |

An application that a browser took is on loan: it may come back whatever `AUTH_ARRIVALS` says. The server refuses it once it took its copy back, as the two went separate ways.

The page of an application that runs in a tab is kept in the browser with its build, by a ServiceWorker that the devkit's `buildWeb` writes as `build/offline.js`, so it opens without a network. It is not kept with `?debug=1`. A new version is fetched in the background, and used once no other page of the application is open. The worker keeps the page as well as the build, which a web server must allow with the header `Service-Worker-Allowed` on `build/offline.js`: `servePage` does.

The `log` keeps one note per application, written before each step: `moveLog` of `core.host.node` in a file of the data directory, that of `core.host.browser` in IndexedDB, `memoryLog` for a test.

The server believes nothing the received databases say of themselves: every object must have the id this host gives to a part of that runtime, and name that runtime and that owner, or the move is refused. So is a database that SQLite finds damaged, such as one whose index says otherwise than its table, and one whose platform tables are not as the platform makes them.

A step of a workflow that was running when the move began runs again on the other side, as after a crash. The person's profile (their name, settings and keys) stays on each host, and so do the public addresses of what an application opened to visitors: while it is away, they show nothing of it. The Durable Objects of a project that the application runs go with it from a server; from a tab they can't go yet, and the application stays there.

These hosts take applications: a server started with `cellbHost` or `serverCommand` ([devkit.app.node](devkit.app.node.md)), and `localHost`. A browser tab sends them. Bun, workerd and Cloudflare take none.

## Storage in the runtime

Loading the package registers the `sqlite` backend, which keeps a mount's files in the cell's own database, and `memory`, which keeps them while the cell is awake. `PageFilesHub` and `servePageFiles` are the two ends of the connection over which a page lends the runtime a storage that only the browser holds.
