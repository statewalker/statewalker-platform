# @statewalker/fragment.scripts

Runs a project's TypeScript files on the platform. A file with a default export is a script: running it calls that function with the input you give, in a Worker of its own, and shows its answer, its log, or its error at the line it comes from. Scripts are built as their files change, so saving a file is enough to run the new version; an earlier version is one click away. A script also runs by itself, every so often or at a time of day, or answers requests as a small page that the project's members open in the Preview. A project's scripts keep rows in a SQLite database and files as blobs, with nothing to set up, and the Data view shows both. They read the project's files, and do more only as far as an administrator lets them.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.scripts/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `list` | Scripts: List | read | agent, mcp | `not-found` |
| `run` | Scripts: Run | write | agent, mcp | `not-found`, `not-built`, `not-used`, `no-script`, `off`, `none`, `locked` |
| `run-file` | Run Script | write |  | `not-found`, `not-built`, `not-used`, `no-script`, `off`, `none`, `locked`, `no-file` |
| `runs` | Scripts: Runs | read | agent, mcp | `not-found` |
| `read-run` | Scripts: Read a Run | read | agent, mcp | `not-found`, `no-run` |
| `stop` | Scripts: Stop | write | agent, mcp | `not-found`, `no-run` |
| `versions` | Scripts: Versions | read | agent, mcp | `not-found` |
| `use-version` | Scripts: Put a Version in Use | write | agent, mcp | `not-found`, `no-version` |
| `set-deploy` | Scripts: Set How Versions Get in Use | write | agent, mcp | `not-found`, `bad-manifest` |
| `set-schedule` | Scripts: Set a Schedule | write | agent, mcp | `not-found`, `no-script`, `no-schedule`, `bad-schedule`, `bad-manifest` |
| `remove-schedule` | Scripts: Remove a Schedule | write | agent, mcp | `not-found`, `no-schedule`, `bad-manifest`, `nobody-to-ask` |
| `set-page` | Scripts: Set the Page | write | agent, mcp | `not-found`, `no-script`, `bad-manifest` |
| `show` | Scripts | read |  |  |
| `list-variables` | Scripts: List Variables | read | agent, mcp | `not-found` |
| `set-variable` | Scripts: Set a Variable | write |  | `not-found`, `still-locked`, `too-many` |
| `remove-variable` | Scripts: Remove a Variable | write |  | `not-found`, `no-variable` |
| `list-sources` | Scripts: List Data Sources | read | agent, mcp | `not-found` |
| `set-source` | Scripts: Connect a Data Source | admin |  | `not-found`, `still-locked`, `bad-source`, `bad-manifest`, `many-sources` |
| `remove-source` | Scripts: Remove a Data Source | admin |  | `not-found`, `bad-manifest`, `no-source` |
| `read-grant` | Scripts: Read the Grant | read | agent, mcp | `not-found` |
| `set-grant` | Scripts: Set the Grant | admin |  | `not-found`, `bad-folder`, `not-offered` |
| `resume` | Scripts: Run What Waits for a Secret | write |  | `not-found`, `still-locked` |
| `show-access` | Scripts' Variables and Grant | read |  |  |
| `list-data` | Scripts: List Data | read | agent, mcp | `not-found` |
| `query-data` | Scripts: Query Data | read | agent, mcp | `not-found`, `bad-sql`, `writes` |
| `change-data` | Scripts: Change Data | write | agent, mcp | `not-found`, `bad-sql`, `nobody-to-ask`, `declined` |
| `read-blob` | Scripts: Read a Blob | read | agent, mcp | `not-found`, `no-blob` |
| `delete-blob` | Scripts: Delete a Blob | write | agent, mcp | `not-found`, `no-blob`, `nobody-to-ask`, `declined` |
| `erase-data` | Scripts: Erase All Data | write |  | `not-found` |
| `copy-data` | Scripts: Copy Data From… | write | agent, mcp | `not-found`, `has-data` |
| `show-data` | Scripts' Data | read |  |  |

**View types**

`org.statewalker.scripts/scripts`, `org.statewalker.scripts/data`, `org.statewalker.scripts/access`

**Menu items and keys**

- `run`: Run Script (`run-file`, key `Ctrl+Alt+R`)
- View: Scripts (`show`); Scripts' Variables and Grant (`show-access`); Scripts' Data (`show-data`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.typescript/module-types` | workspace | any |  |
| `org.statewalker.scripts/scripts` | workspace | any |  |
| `org.statewalker.scripts/building` | workspace | any |  |
| `org.statewalker.build/builder` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |
| `system.files/nature` | workspace | any |  |
| `system.files/nature` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.build/project-template` | workspace | any |  |
| `org.statewalker.scripts/made-data` | workspace | any |  |
| `org.statewalker.scripts/databases` | workspace | any |  |
| `org.statewalker.scripts/releases` | workspace | any |  |
| `org.statewalker.build/problem-source` | workspace | any |  |
| `org.statewalker.preview/source` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.scripts/seconds` | `"60"` | Longest run of a script (choice, group `scripts`) |
| `org.statewalker.scripts/lines` | `"1000"` | Longest log of a run (choice, group `scripts`) |
| `org.statewalker.scripts/days` | `"10"` | Runs are kept for (choice, group `scripts`) |
| `org.statewalker.scripts/minutes` | `"1"` | Least time between two scheduled runs of a script (choice, group `scripts`) |

**Halves**

- Server part (its fragment instance): `rpc`, `fetch`, `answer`, `load`, `made`, `touched`, `notMade`, `tables`, `blobs`, `query`, `getBlob`, `deleteBlob`, `asked`, `eraseAll`, `eraseOf`, `tablesOf`, `copyOf`, `keyOf`, `moved`, `used`, `export`, `import`, `stopAll`, `take`, `portable`, `install`, `build`, `follow`, `told`, `turn`, `alarm`, `toldWaiting`, `resumeNow`, `resume`, `variables`, `setVariable`, `removeVariable`, `sources`, `setSource`, `grant`, `aiUsed`, `setGrant`, `committed`, `versions`, `use`, `state`, `start`, `wait`, `runs`, `run`, `stop`.
- Client half (`../client/client.tsx`): the components `ScriptsPanel`, `ScriptsDataPanel`, `ScriptsAccessPanel`.
- Host bindings (its server part's context): `ctx.loader`.

**Requires**

`system.l10n/api` (adapter), `system.files/nature` (adapter), `system.files/project` (adapter), `system.files/manifests` (adapter), `runtime/projects` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- **Two templates** for "New Project…" (File, New; of `org.statewalker.build`). "Scripts" is a page that keeps notes, a script with a schedule (paused) that tells the new ones, and the table they share. "Small API" answers requests with JSON, one route per line, and keeps its rows in a table.
- **A script** is a `.ts`, `.tsx`, `.js`, `.jsx`, `.mts` or `.mjs` file of the project with a default export, tests, configurations and `.d.ts` files left out. It is `export default async (input) => answer`. The input and the answer are JSON; a `Response` is answered as its status, headers and text. Scripts import the project's other files and packages of the npm registry.
- **The nature "Scripts"** turns a project into one of scripts: `"natures": ["org.statewalker.scripts"]` in its `.project/manifest.json`, or the kind "Scripts" in its settings. Its files are then built by `org.statewalker.build`; an error of the build is a problem at its line, and the last version that built stays in use.
- **Packages** come in the version that `package.json` asks for. The first version found for a range is kept for the project, so a script does not change by itself. A package that `package.json` does not name stays at the version of its first build.
- **`run`** answers when the run ends. **`run-file`** runs the script in front of you with no input and shows it in the view. Both need write access to the project; the lists, the runs and their logs need read access.
- **The view** has the scripts, an input as JSON or text, the last runs, one run with its input, answer, log and error, and the versions. The error's place opens the file at its line. Each member has their own.
- **A run is kept** for 10 days (a setting), with the 20 last versions of a project's scripts: its log up to 1000 lines (a setting) of 4000 characters and 5 million characters in all (the others are counted), its answer up to 200 000 characters, an error up to 4000. When the host stops in the middle of a run, the run is `interrupted` and keeps the log it had.

**Versions.** Each good build whose code changed is a version, with its time and, once its files are committed and nothing else is changed, its git commit. The last 20 are kept, and the one in use whatever its age.

- By default saving puts each version in use. With "Put each save in use at once" off (`set-deploy`, or `"scripts": { "deploy": "hand" }` in `.project/manifest.json`) a new version waits, the view says so, and what runs stays the same until someone puts it in use. The first version waits too.
- The view's "Versions" button lists them. "Use" beside a version, or `use-version`, puts an earlier one in use again. With saving in use at once, the next change of a script puts its own version in use.
- A run in progress finishes on the version it started with. A version holds the code alone: the data is the same for all.

**Schedules.** One a script, in the project's `.project/manifest.json`; the view and `set-schedule` write it:

```json
"scripts": {
  "triggers": [
    { "file": "digest.ts", "on": "schedule", "every": "0 8 * * *", "timeZone": "Europe/Paris" },
    { "file": "watch.ts", "on": "schedule", "every": "15 minutes" }
  ]
}
```

- `every` is a number of minutes, hours or days, or a cron expression of five fields. A cron expression is in `timeZone`, UTC without one, and follows its summer and winter time. A script runs at most once a minute.
- **A schedule runs once someone has turned it on**: "Start" in the view, or `set-schedule`. That is not in the manifest, so a copied project, and an entry written there by hand, or whose times are changed there, start paused.
- The script gets `{ lastRunAt }`: when its schedule last ran it (ms), `null` the first time.
- The next time is kept before the script starts. When the host was off, what was missed runs once. A run cut off by a restart is `interrupted`, and is not tried again before its next time.
- Two scheduled runs of a script are at least a minute apart, or what the setting says; the times in between are passed over.
- A script still running when its schedule comes again is not started twice: its log says so.
- Who turned the schedule on is told when it starts to fail, once, on their open page; again only after it went well. The view shows it as long as it fails.
- A schedule is the project's: it goes on when who turned it on is no longer a member.
- In a browser tab, schedules run while the tab is open.

**The page.** One script of a project can answer requests, a function from the standard `Request` to a `Response`:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (request: Request, { sql }: ScriptContext) => {
  await sql("create table if not exists notes (text)");
  if (request.method === "POST") {
    await sql("insert into notes values (?)", String((await request.formData()).get("text")));
    return new Response(null, { status: 303, headers: { location: "/" } });
  }
  const notes = await sql("select text from notes");
  return Response.json(notes);
};
```

- "It answers the project's requests" in the view, `set-page`, or `{ "file": "main.tsx", "on": "http" }` among the triggers of the manifest says which one. A library made for `Request` and `Response` works too: `export default app.fetch` with Hono.
- **Members open it in the Preview** ("Open the page"), on an origin of its own. A version put in use loads the open page again. The page has no public address.
- **Beside a site.** Where a build writes pages, as for notebooks, the site's files answer first, and the script gets every address the site has no file for, and every form or other request that sends something. So a cell of a notebook reads the project's rows with `await fetch("/api/notes").then((r) => r.json())`, and a `<form method="post" action="/api/notes">` posts to the script.
-
- **Who is answered:** a member who may read the project and the script; anyone else, and an agent, gets a 404. A member who may not write is answered `GET` and `HEAD`, and a 403 for anything else, as a form that posts.
- **What the script gets** is what the page sent: its address, method, headers and body. Never the member's token, a cookie, their address or their browser's own headers. Cookies that it sets are dropped.
- An answer comes whole, at most 10 MB, within the longest run of a script: nothing is streamed, and there are no WebSockets. Six requests of a project are answered at a time; the others wait.
- **Each request is a run**, with who asked, its log and its error; of those, the last 500 are kept. A script that fails answers 500 with the error and its place.

**Data files.** A script named after a data file makes that file, so `data/weather.json.ts` makes `data/weather.json`:

```ts
// a notebook of the project reads it: FileAttachment("data/weather.json").json()
export default async ({ lastRunAt }: { lastRunAt: number | null }) =>
  (await fetch("https://api.example.org/weather?city=Paris")).json();
```

- **The name says which file**, by a known extension of data before `.ts`, `.js` and the like: `json`, `geojson`, `csv`, `tsv`, `txt`, `md`, `xml`, `yaml`, `svg`, `png`, `jpg`, `webp`, `pdf`, `mp4`, `zip`, `parquet`, `arrow`, `sqlite`, `xlsx`, `bin` and their relatives. It has that extension's content type.
- **What it returns is the file:** a text, bytes, a `Blob` or a `Response` as they are, anything else as JSON, at most 10 MB. Nothing, or a `Response` that is not a success, is a failure. It is given `{ lastRunAt }`, when the data was made last (ms), `null` for never.
- **When it runs:** when a page of the project asks for the file and there is none, or its code (its own files and the packages) changed since; when someone runs it; and by its schedule, as any script. A copied project and a build run nothing.
- **When it fails,** the pages keep the last good data, and Problems tells why. The same code is tried again half a minute later at the soonest. With no data yet, the page is answered 500 with the error.
- **How old it is:** the answer has `last-modified`, when the data was made, and `x-data`, `ok` or `failed` when a run since then failed: `(await fetch("data/weather.json")).headers.get("last-modified")`. A page reads the data when it loads; one that stays open asks again by itself if it wants to follow it.
- **Where it is:** a blob of the project's data, `made/data/weather.json`, never a file of the project. So a refresh is no change in git and builds nothing, and other scripts read it with `blobs.get`. The script's source is not among what a build publishes.
- **A file of the project goes first:** where `data/weather.json` exists, the script is not used, and Problems says so. Of two scripts for one file the first by name is used, and Problems names the other.
- **Who is answered** is as for the page: a member who may read the project and the script.
- **For other fragments** the adapter `MadeData` reads it as their caller, and `@statewalker/fragment.scripts/made` in a page; the change `DataMade` tells that it is another one. `org.statewalker.sql-tables` asks it in SQL. An agent, and the runtime's own work, get what is there and start no script.

**Data actions.** A script named `<name>.action.ts` (or `.js` …) changes data, the pair of a script that makes a data file. A form of a page made of queries ([`org.statewalker.sql-pages`](../org.statewalker.sql-pages)) runs it:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async ({ item, amount }: { item: string; amount: number | null }, { sql }: ScriptContext) => {
  if (!amount) throw new Error("How many?"); // shown at the form, which keeps what was entered
  await sql`insert into supplies (item, amount) values (${item}, ${amount})`;
  return `${item} is on the list.`;
};
```

- **The name is its consent:** a form may come out of data, so it can name no other script. What it is given comes from a page, its hidden fields too: the action checks it.
- **What it may change** is what any script may: the project's database and blobs, files in the granted folder, what the data sources let it. **Who may run it** is who may run any script: write access to the project.
- **When it has run,** also when it failed, the data files that scripts make from the project's database, its blobs or a data source are old, and so are those made from a file that it wrote: the pages that show them ask for them again. Data that a script fetches from an address of its own, with no data source, stays until it is made again in another way.

**What scripts keep.** A script's second argument is the project's own database and blobs, shared by all its scripts:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (text: string, { sql, blobs }: ScriptContext) => {
  await sql("create table if not exists notes (id integer primary key, text)");
  await sql`insert into notes (text) values (${text})`;
  await sql.batch([["update notes set text = ? where id = ?", "tea", 1], "delete from notes where id > 9"]);
  await blobs.put("last.json", JSON.stringify({ text }));
  const last = await blobs.get("last.json"); // a Response, undefined for none
  return { rows: await sql("select * from notes where text = ?", text), last: await last?.json() };
};
```

- `sql(statement, ...values)`, or a template whose parts are values, answers the rows. `sql.batch([...])` applies its statements whole or not at all, and answers the rows of each. A transaction that stays open while the script does something else is not possible: `begin` is refused.
- `blobs` has `get`, `put` (a text, bytes, a `Blob` or a `Response`, at most 10 MB), `delete` and `list(prefix?)`.
- The names `kv`, `_job`, `_jobs`, `_job_log` and those that begin with `_cf_` or `fs_blobs_` are the platform's: a statement that has one is refused, also as a text. Give such a text as a value.
- **Where it is.** In an instance of the server part that holds nothing else, so no SQL of a script reaches the runs or their logs. A restart and a new version of the scripts leave it as it is. A runtime's export and import carry it, when the export is asked with its data.
- **By hand.** The Data view lists the tables and blobs, runs a query, and downloads or deletes a blob. `query-data` reads (it refuses a statement that writes, and a recursive one, which may have no end) and needs read access to the project; `change-data`, `delete-blob` and `erase-data` need write access. A query shows at most 500 rows.
- **Erasing it.** "Erase all data…" in the view, or `erase-data`, erases every table and blob for good; the runs stay. Removing the runtime erases it too. Deleting the project's folder does not: erase the data first, or a project made there later finds it, as does one renamed to that address that was never built or run.
- **A project renamed or moved** by a command of the files, with a folder it is in too, keeps all that is kept beside it: data, variables, secrets, grant, runs, versions, and its schedules stay on. So does one that was put in another project's folder, where it is no project of its own, once it is out again. One moved in another way (by git, by another program, with a storage mounted under another name) starts with none, and finds all again when it is back at its address. If a command of the files brings it back after it was built, run or given something there, it keeps what it has from there, and what it had before is no longer shown (it is not erased).
- **A copy** of a project starts with no data, no variable and no grant, and its schedules are paused. "Copy the data" in the Data view, or `copy-data`, gives it the tables and blobs of another project, as long as it has none.

**What scripts may do: files, commands, variables.** The second argument has these too:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (_: unknown, { files, call, vars }: ScriptContext) => {
  const notes = await files.list("notes"); // [{ name, path, folder, size }, …]
  const today = await files.read("notes/today.md"); // a Response, undefined for none
  const problems = await call("org.statewalker.build/problems", { project: "tools" });
  await files.write("out/digest.md", `${notes.length} notes\n${await today?.text()}`);
  return fetch("https://api.example.org/send", { headers: { authorization: `Bearer ${vars.API_KEY}` } });
};
```

- **Without a grant** a script reads the files of its project and nothing more. No name that begins with a dot is open to it, nor to an import, so neither the manifest, `.git` nor `.env`; nor is a file that a path rule hides from some member or agent of the project, since whoever reads the project reads what its scripts log. An agent held to a part of a project (a chat on a collection) sees none of its scripts, since they read all of it.
- **The grant** lets the scripts of a project write and delete files in one folder of it, run the commands it names, and ask the owner's model (below). An administrator sets it, in the view "Variables and grant" or with `set-grant`; never an agent. The commands offered are those agents may run, without the administrators', the system fragments', the sandbox's, the scripts' own, and those that ask an agent's user first (a deployment). Taking it back holds at once, also for a run in progress.
- **Whose act it is.** A run acts under the grant, not as the person who pressed Run. A command it runs is the runtime's own work: it names no person, and path rules do not narrow it, so grant one only where all it can reach may be reached. A command that needs a person refuses. The run's log keeps each file written or deleted and each command run or refused, also beyond its 1000 lines; a run has at most 1000 of them.
- **Variables** are set in the same view or with `set-variable`, and read as `vars.NAME`. They are kept beside the scripts, not in the project, so a copied project has none.
- **A secret** is a variable whose value is in the owner's vault: only the owner sets one, on their page. Its value is not in the project, the instance, the log, the answer or the error, where it shows as `•••`. It is given only to a script that writes its name in its own files. What a script writes in its data, in a file or in a page's answer is its own doing.
- **A locked secret.** The vault opens on the owner's page alone. A run by hand is then refused, with the reason. A scheduled run waits (`waiting`): the owner is told once, on their open page, with a button that unlocks the vault and runs what waits. It also goes on at its next time once the vault is open.
- **Whoever may change a project's scripts uses its grant and its variables, secrets included.** Give them to a project whose writers you trust with them.

**The owner's language model: `ai`.** A script can write, sort out or answer with the model that the workspace's owner chose:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (question: string, { ai }: ScriptContext) => {
  const { text, sources } = await ai.ask("docs", question); // "It opens at nine [1]."
  const { urgent } = await ai.data<{ urgent: boolean }>(question, {
    type: "object",
    properties: { urgent: { type: "boolean" } },
    required: ["urgent"],
  });
  const title = await ai.text(question, { system: "Give it a title of five words", use: "fast" });
  return { title, text, urgent, from: sources.map(({ path }) => path) };
};
```

- **Two have to say yes.** The project asks for it in its manifest, `"scripts": { "ai": true }`, and an administrator allows it in the view "Variables and grant" or with `set-grant`, with the most tokens of a month. Never an agent. `read-grant` tells what was used.
- **Visitors.** The administrator also says how many tokens a day each who opens the project's page may use. Without that, a visitor who has no account gets no answer of the model. Visitors are told apart by their network address, which the connection or the web server in front gives and a visitor from the internet can't write ([Public addresses](../../docs/reference/http-api.md#public-addresses)), so someone with many addresses counts as many. A data file that a visitor's request has made counts as theirs. No address is kept, only a digest of it, for its day.
- **A deployment** has a grant of its own, which starts empty: what was allowed to the project is not allowed to it.
- **`ai.ask`** answers from the documents of a folder or a file of the project, of a collection in it, or of a data source that is a folder (`{ source: "papers" }`), and cites them by number. It needs the wiki in the application. Documents that a path rule hides from a member of the project are left out. A collection that names other projects' files is refused until an administrator connects their folder as a data source.
- **`ai.extract`** answers typed rows from documents, one of each or, with `each`, one of each thing in them: `await ai.extract("invoices/**/*.pdf", [{ name: "total", type: "decimal" }], { about: "Amounts are in euros" })` gives `{ rows, problems, leftOut }`. Return the `rows` of a data script (`invoices.json.ts`) and they are a data file; insert them with `sql` and they are a store. It needs [`org.statewalker.extractions`](../org.statewalker.extractions#from-a-script) in the application, which checks each value and keeps what was read.
- **`ai.data`** checks the answer against the schema, which has plain keywords alone: no `pattern`, no `$ref`.
- The key, the address and the name of the model never enter the script's Worker. A run asks one thing at a time; each request is in its log with its tokens. The owner's own monthly limit (`system.agents/monthly-tokens`) holds over all.
- **A notebook** has it through its project's page: a cell asks `fetch("/api/…")`, and the script answers. An application exported to run alone has no `ai`.
- **New Project…** has two to start from: **Answers from Documents** and **Nightly Digest**.

**Data sources: a service, a database, a folder, by name.** A project names what its scripts read, and an administrator says in each place what the name stands for:

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (city: string, { sources }: ScriptContext) => {
  const { weather, shop, media } = sources;
  const today = await weather.fetch(`today?city=${city}`); // a Response, the key added
  const orders = await shop.sql`select * from orders where city = ${city}`; // rows
  await media.write("weather.json", await today.text());
  return orders.length;
};
```

- **A web service** has an address and, if it needs one, a key. `fetch(path, init)` asks for a path under that address and for no other, also after a redirect. The key is sent as `Authorization: Bearer`, or as it is in the header you name. A script only reads (GET, HEAD) unless the source lets it send. An answer has at most 10 MB and comes whole.
- **A SQL database** is asked over HTTP, with `sql(statement, ...values)` or a template, in its own SQL: libSQL (Turso), Cloudflare D1 (its REST address, `…/accounts/<id>/d1/database/<id>`) or Postgres at Neon, whose key is the connection string. What a statement may do is what the token allows: give a token that only reads where that is enough. The requests follow each protocol's documentation and are tested against stand-ins, not against a live account.
- **A folder** of any storage mounted here, `resource://…`, has `read`, `list`, `write` and `delete`, as `files` has, and is only read unless the source lets scripts write. The administrator who connects it opens all of it but the names that begin with a dot: path rules do not narrow it. A run that an agent starts is refused the files there that are closed to the agent (a chat about chosen documents, a folder that is restricted); while any are, it runs no granted command either, nor asks the model about documents (`ai.ask`, `ai.extract`), for those reach all files.
- **The key** is in the owner's vault. The platform does the asking, so the key never enters the script's Worker, and it is hidden in the message of a refusal. A service that answers its own key tells it to the script.
- **Where it is kept.** The project's manifest has names and kinds alone (`scripts.sources`), so they go with it to git and to a copy. The addresses and the keys stay here: a copied project names its sources and has none connected. Another address takes its key anew.
- Only an administrator connects or removes one, with the view "Variables and grant" or `set-source`, and never an agent. Members and agents see names, kinds and whether each is connected. What a run sends or writes through one is in its log and counts among its 1000 acts.
- A locked vault holds a run as a secret does, for the sources that its files name. Whoever may change the scripts uses the sources.
- **For other fragments** the adapter `ProjectDatabases` runs statements on a database of the project, all or none. `org.statewalker.extractions` writes its tables so.

**Scripts that came built.** The adapter `Releases` takes the version in use of a project and puts it in use in another one, of the nature `org.statewalker.scripts/built`, which no build makes: [`org.statewalker.deploy`](../org.statewalker.deploy) deploys projects with it. Such a project runs its scripts where the application has no builders. `Releases.standalone`
gives a project's scripts as the modules, configuration and data of a Worker that runs them with no
platform (`src/standalone/worker.ts`, bundled by `scripts/build-standalone.mjs`).

**Agents.** The assistant's agents, and outside agents over MCP, have the commands people have: they list, run and stop scripts, read runs and their logs, query and change the data, set schedules, the page and the version in use.

- The skill `scripts` tells how a script is written, built, run and corrected. An agent is told a line on it in every session, and reads it with the assistant's `read-skill`.
- The owner's agent policy decides as for every command: reads run, writes ask, unless the owner chose otherwise. **`set-schedule` asks also where writes are allowed**, since a schedule goes on by itself; "Allow" for that very command, in the settings, ends the question.
- Not for agents: the grant, connecting or removing a data source, setting or removing a variable, erasing all the data, going on with runs that wait. They read which variables there are, never a secret's value.
- A script that an agent writes runs with the project's grant and variables, as one that a person writes. Leave writes and `run` to be asked about where that matters.
- A run says which agent started it, beside the person it did so for.

**What a run can reach.** The script's Worker has no binding, no variable and no key of the host; of the platform it has what is above, asked for call by call. Its network is the host's: the public internet, and no private address on workerd, Cloudflare and CellB unless the application opens them. In a browser tab it is the browser's `fetch`, with its rules for other origins.

**The limits** are settings, under Scripts: the longest run (10 seconds, 1 minute, 5 minutes), the least time between two scheduled runs, the longest log and how long runs are kept. A run also ends by `stop`, and by the memory that the application gives a loaded Worker (`worker_loaders`, `memory_mb`). On workerd and Cloudflare, which end no Worker, a run that is stopped or over its time ends at its next step: the next turn of a loop or call of a function. A request already sent goes on.

| Host | Scripts | A loop that never pauses | Memory |
| --- | --- | --- | --- |
| Browser tab | on | ended at the time limit | the tab's |
| workerd | on | ended after a billion steps, about a second | `limits.memory_mb` of `worker_loaders` |
| Cloudflare | on | ended after a billion steps, about a second | Cloudflare's own limit |
| CellB on Node | off until the operator turns them on | ended at the time limit | `limits.memory_mb` |
| CellB on Bun | off until the operator turns them on | ended at the time limit | no limit |
| Node, in process | none: the host loads no Worker | | |

**Off on a Node or Bun server.** There a loaded Worker could read the server's files and its environment, its keys among them. Scripts stay off until the server's operator sets `STATEWALKER_SCRIPTS=on` in its environment. Do so only where everyone who may write a project may also read that server. On these hosts an error has its message, without its place in the source.

- **Run Script** builds first when something changed. With a panel in front it takes the script chosen in the Scripts view, and it says why when it can't run one.

## Requires

- `@statewalker/fragment.git` where the application has it: the commit of a version.
- `@statewalker/fragment.preview` (`PreviewSource`, `./pages`): where the application has it, a project's page opens there.
- `@statewalker/fragment.build` (`Builder`, `Build`), `@statewalker/system.files` (`Nature`, the projects and their files), `@statewalker/system.workbench` and `@statewalker/system.l10n`.
- A Worker Loader, `worker_loaders` with the binding `LOADER` in the application's `wrangler.jsonc`.
- esbuild on every host but Node, given as [`org.statewalker.build-bundle`](../org.statewalker.build-bundle) says (`useEsbuild`). On Cloudflare, where each fragment has a Worker of its own, the application's `src/hosts/org.statewalker.scripts.ts` calls it.
- The npm registry, for a script that imports a package.

## Use

```ts
import { withServer } from "@statewalker/core.sdk";
import scriptsRuntime from "@statewalker/fragment.scripts";
import { ID, RunScript } from "@statewalker/fragment.scripts/api";
import { server } from "@statewalker/fragment.scripts/server";
import { Build } from "@statewalker/fragment.build/api";
import { WriteFile } from "@statewalker/system.files/api";

// in the application's catalog
const scripts = withServer(scriptsRuntime, server);

// in a runtime of it
const write = (path: string, text: string) =>
  app.run(WriteFile, { uri: `resource://notes/tools/${path}`, text });
await write(".project/manifest.json", JSON.stringify({ name: "tools", natures: [ID] }));
await write("greet.ts", "export default (name: string) => `Hello, ${name}!`;\n");
await app.run(Build, { project: "tools" });
await app.run(RunScript, { project: "tools", file: "greet.ts", input: "Ada" });
// { state: "ok", answer: "\"Hello, Ada!\"", log: [], … }
```

An application lists `org.statewalker.scripts` in its `Application.fragments`, and the `src` and `client` folders among its stylesheet's sources.

## Test

- `tests/runs.test.ts` (inside workerd): a script with its input, answer and log; a package of the registry; an error at its line; the time limit, a stop, and a loop without end, after which the next script runs; a log and an error too long; the fragment removed with its data and added again; no variable of the host in reach; the last good version stays in use.
- `tests/runner.test.ts` (inside workerd): a run stopped or over its time does nothing more.
- `tests/data.test.ts` (inside workerd): rows and blobs through scripts and commands; a batch applied whole or not at all; the platform's names refused; who may read and change; the export, the import and the erasure. `tests/statements.test.ts`: what a statement names and whether it only reads.
- `tests/access.test.ts` (inside workerd): what is refused without a grant and with one, dot names, paths that leave the project, a hidden file; who changes the grant; a secret that is told nowhere. `tests/waiting.test.ts`: a scheduled run that waits for a locked secret, and how it goes on; `tests/told.test.ts`: who is told.
- `tests/ai.test.ts` (inside workerd): who may ask the model, what it is told, answers from documents that nobody is kept from, the limits of a month and of a visitor, the two templates.
- `tests/sources.test.ts`: what each kind of data source is asked, and inside workerd, scripts that use the three by name; the key told nowhere; who connects one; a copied project.
- `tests/versions.test.ts` (inside workerd): going back, deploying by hand, a run that finishes on its version, how many are kept, the git commit.
- `tests/scheduled.test.ts` (inside workerd, on a clock the test sets): a schedule due, missed, still running, failing, paused and removed. `tests/schedules.test.ts`: when it comes next, in summer and winter time.
- `tests/loaders.test.ts` (inside workerd): data files made when first asked for, kept, made anew by a schedule, by hand and by new code; a failure; who may read them; two scripts for one file.
- `tests/page.test.ts` (inside workerd): a form that posts, what the script gets of a request, who is answered, an error, many requests at once, and the Preview that follows the version in use.
- `tests/sleep.test.ts` (inside workerd): the runs and their logs are there after the instance slept.
- `tests/views.test.ts` (inside workerd): the views show a member the runs and the data, and what changed.
- `tests/node.test.ts`: on the in-process Node host, scripts are listed and refused.
- `tests/steps.test.ts`, `tests/parts.test.ts`, `tests/tables.test.ts`: the counted steps, the tables of an earlier version, what is a script, on which host they run, an error traced to its source.
- `tests/client.test.tsx` (jsdom), `tests/contract.test.ts`, `tests/l10n.test.ts`: the panel, the contract, the translations.
- `node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare`: the same on each host, with the memory limit, the private addresses, a restart in the middle of a run, and the data after it and after a new version, a grant given and taken back, a request to a page (except in the tab), and a schedule that the host's alarm runs after a restart.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-bundle`](../org.statewalker.build-bundle), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.typescript`](../org.statewalker.typescript), [`org.statewalker.wiki`](../org.statewalker.wiki), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.sql-pages`](../org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`org.statewalker.workers`](../org.statewalker.workers), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
