# @statewalker/fragment.extractions

Fills typed tables from your files with a language model. A small file, `<name>.extraction.json`, names the files and describes the tables and their fields in words; the tables appear beside it as Parquet files that SQL, query pages and notebooks use by name (or as CSV or JSON lines, and in a SQL database of the project), each value with the words of the file that prove it. Code checks what the model answers, and what can't be proved stays empty, with the reason.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.extractions/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `run` | Fill Tables from Files | write | agent, mcp | `not-found`, `not-a-definition`, `nothing`, `busy`, `in-the-way`, `out-of-reach`, `held`, `no-meaning`, `nobody-to-ask`, `declined`, `no-database`, `no-model` |
| `status` | Tables from Files: Status | read | agent, mcp | `not-found`, `not-a-definition` |
| `try` | Try a Definition on a Few Files | write | agent, mcp | `not-found`, `not-a-definition`, `nothing`, `no-model` |
| `suggest` | Suggest Fields for Tables from Files | write | agent, mcp | `nothing`, `no-model`, `no-answer` |
| `ask` | Fill Tables… | write |  | `not-found`, `not-a-definition`, `nothing`, `busy`, `in-the-way`, `out-of-reach`, `held`, `no-meaning`, `nobody-to-ask`, `declined`, `no-database`, `no-model`, `no-files` |
| `allow` | Allow Automatic Updates of Tables | admin |  | `not-found`, `not-a-definition` |
| `ask-allow` | Allow Automatic Updates of Tables… | admin |  | `not-found`, `not-a-definition`, `not-a-number` |
| `forbid` | Stop Automatic Updates of Tables | admin |  |  |
| `grid` | Tables from Files: Rows | read |  | `not-found`, `not-a-definition`, `no-table` |
| `change-column` | Change a Column of Tables from Files | write |  | `not-found`, `not-a-definition`, `no-table`, `no-column`, `no-change`, `nobody-to-ask` |
| `locate` | Tables from Files: Find a Value's Words | read |  |  |
| `export` | Export Tables from Files | read |  | `not-found`, `not-a-definition`, `no-table`, `out-of-reach` |
| `new` | New Table from Files… | write |  |  |

**View types**

`org.statewalker.extractions/definition`

**Menu items and keys**

- File: New Table from Files… (`new`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.extractions/store` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `system.files/file-actions` | workspace | any |  |
| `org.statewalker.extractions/editor` | resource | ..extraction.json | `editor` |
| `org.statewalker.scripts/rows-from-files` | workspace | any |  |
| `org.statewalker.assistant/plugin` | workspace | any |  |
| `org.statewalker.build/problem-source` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Server part (its fragment instance): `missing`, `get`, `put`, `words`, `keepWords`, `scores`, `score`, `use`, `stood`, `stand`, `home`, `used`, `drop`, `forgetFailed`, `followed`, `note`, `spend`, `start`.
- Client half (`../client/client.tsx`): the components `ExtractionGrid`.
- Host bindings (its server part's context): `ctx.workflows`.

**Requires**

`system.l10n/api` (adapter), `system.agents/model` (adapter), `org.statewalker.build/products` (adapter), `runtime/views` (adapter), `system.workbench/api` (adapter)
<!-- provides:end -->

- **New Table from Files…** (`new`), in the File menu and in the menu of files and folders, asks which files and what to find in each, writes a definition beside them and opens it. The model proposes the columns; without one, each thing named is a column of text.
- **Fill Tables…**, in the menu of an `.extraction.json` in the files panel (`ask`), tells how many files the model has to read and about how much text that is, and starts on a yes.
- **`run`** starts at once, as a job of its caller: they can follow and stop it, and it keeps to their token limit. It answers what it will read, and how many files it leaves out.
- **`status`** asks no model: how each file stands, what a run would read, and which files are left out. **`try`** reads up to 5 files, answers their rows with the words behind them, and keeps nothing.
- **Tables that follow their files**, with `"update": "auto"`: an administrator allows it for a definition, with the most tokens of a month (`allow`; `ask-allow` asks for them in a dialog), and takes it back (`forbid`). See [below](#tables-that-follow-their-files).
- **The grid**, which a definition's file opens in: its files as rows and its fields as columns, with what filling the tables would cost over them. See [below](#the-grid). `grid`, `change-column`, `locate` and `export` are what it asks, for other views too.
- The problems of the definitions of a project, in the Problems view: one that can't be used, files that failed, updates that stopped. A definition is listed there once its tables were filled or its updates allowed.
- **For agents**: `run`, `try`, `suggest` and `status` are open to agents and MCP, and the skill `extract` explains them. **`suggest`** reads up to 3 sample files and proposes a definition for what is wanted, with the owner's strong model; it writes nothing. An agent held to some files reads no others, and fills no tables whose definition names more than these, as the others' rows would be lost. It can't give the permission for automatic updates.
- **For scripts**: `ai.extract` ([below](#from-a-script)).
- `./extract`: functions that keep nothing.
  - `extractRows(model, { text, tables, about }, { larger })` reads one text and gives the rows of each table, the words behind each value, what is missing and why, and the tokens used.
  - `readDefinition(text)` reads a definition's file, or tells what is wrong with it and where (a JSON Pointer).
  - `tablesOf(schema, name)` takes a JSON Schema as tables and fields, or tells what no field can say and where.
  - `columnOf(field)` is the SQL type of a field's column.
- `./api`: the commands, and the types of a definition (`Definition`, `Table`, `Field`) and of what is given back (`Extracted`, `Evidence`, `ExtractionProblem`).

## Requires

- `Model` (`system.agents`): the owner's fast model reads, and their strong one helps where a definition says `"larger": true`.
- `Products` and `ProblemSource` (`org.statewalker.build`): the text of each file, and the place for its problems. The text is from the same chain that the search uses, so PDF, Word, Excel, e-books and recognized scans are read where the application has the fragments that read them.
- `L10n`; jobs (`system.jobs`), to fill tables; `FileContent` and `Access`, to write the files as their caller may.
- `Meaning` (`org.statewalker.search`), where `find` has phrases; without it only patterns are taken.
- `ProjectDatabases` (`org.statewalker.scripts`), where a definition names a database; an application without it can't write to one.
- `org.statewalker.sql-tables`, for the form of the `.database.json`; an application that lists it can query the tables. `org.statewalker.collections`, for the rules of `files`.
- `org.statewalker.office`, for the form of the Excel workbook that is exported.
- `hyparquet-writer` writes Parquet in plain JavaScript, so that no host needs DuckDB to fill tables.

## Use

Put this beside your files, as `suppliers.extraction.json`:

```json
{
  "title": "Supplier invoices",
  "files": ["house/invoices/**/*.pdf", "!house/invoices/drafts"],
  "about": "Amounts without a currency are in euros.",
  "tables": {
    "invoices": {
      "fields": [
        { "name": "supplier", "type": "text", "required": true, "description": "Who issued it" },
        { "name": "total", "type": "decimal", "description": "Total to pay, tax included" },
        { "name": "paid", "type": "boolean", "description": "Whether it says it was paid" }
      ]
    },
    "lines": {
      "each": "one line of the table of goods",
      "fields": [{ "name": "item", "type": "text" }, { "name": "amount", "type": "decimal" }]
    }
  }
}
```

```ts
import { Run, Status } from "@statewalker/fragment.extractions/api";
import { QuerySql } from "@statewalker/fragment.sql-tables/api";

const definition = "resource://house/suppliers.extraction.json";
await app.run(Status, { definition }); // { files: 12, tokens: 31000, states: { waiting: 12 }, … }
const { job } = await app.run(Run, { definition });
// once the job has ended
await app.run(QuerySql, {
  files: ["resource://house/suppliers/suppliers.database.json"],
  sql: "select supplier, sum(total) from invoices where not paid group by supplier",
});
```

Other code can read one text, with no file and no job:

```ts
import { extractRows } from "@statewalker/fragment.extractions/extract";

const model = workspace.requireFor(Model, undefined);
const got = await extractRows(model, { text, tables, about }, { larger: model });
got.tables.invoices; // [{ supplier: "Acme Ltd", total: "1234.50", paid: true }]
got.evidence; // [{ table: "invoices", row: 0, field: "supplier", quote: "of Acme Ltd", by: "reader" }, …]
got.problems; // what is empty for another reason than that the document does not say it
```

### From a script

A script of a project gets typed rows with no definition, and what it returns is a data file (`data/totals.json.ts` makes `data/totals.json`):

```ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (_: unknown, { ai }: ScriptContext) => {
  const { rows, problems, leftOut } = await ai.extract<{ supplier: string; total: string }>(
    ["invoices/**/*.pdf", "!invoices/drafts"],
    [
      { name: "supplier", type: "text", description: "Who issued it" },
      { name: "total", type: "decimal", description: "Total to pay, tax included" },
    ],
    { about: "Amounts are in euros." },
  );
  if (problems.length || leftOut) console.log(`${problems.length} problems, ${leftOut} left out`);
  return rows; // [{ supplier: "Acme Ltd", total: "1234.50", _file: "invoices/a.pdf" }, …]
};
```

It keeps to the grant of the project's scripts ([the model](../org.statewalker.scripts)), and each few files are counted before the next are read. The answers are kept as those of a definition, so a run that reached its time or the limit goes on with the next one. A file that some members of the project may not read is left out.

### A definition

- **`tables`** has one table or more, by name. A table with **`each`** ("one line of the table of goods") gives a row for each of these; without it, a document gives one row.
- **A field** has a `name` (the column), a `type` and a `description`, which the model reads. It may have an `example`, `required`, `list: true` (not for a boolean), a choice's `options`, a number's `unit`, `minimum` and `maximum`, and a decimal's `digits` after the point (2).
- **`about`** is told once, for all fields. **`files`** names the documents, as in a collection: `<project>/<path>`, a folder or a mask, and `!` leaves out.
- **`larger`**, `true`, asks the strong model too: it confirms each yes, and is asked where an answer fails the checks. Without it the fast model reads alone.
- **`update`**, `"auto"`: the tables are to follow their files.
- **`find`** and **`only`**: [which files are read at all](#search-first-for-rare-things-in-many-files).
- **`save`** and **`to`**: [what the tables are saved as, and a database](#other-formats-and-databases).
- Names are letters without accents, digits and `_`, and begin with a letter. A definition has 100 fields at most.

| Type | Value | Column |
| --- | --- | --- |
| `text`, `choice` | text | `VARCHAR` |
| `integer` | number | `BIGINT` |
| `decimal` | its digits as text, `"1234.50"` | `DECIMAL(18, 2)` |
| `boolean` | true or false | `BOOLEAN` |
| `date` | `"2026-03-03"` | `DATE` |
| `datetime` | `"2026-03-03T09:30:00"`, the time as the document tells it, its zone left out | `TIMESTAMP` |
| any with `list: true` | an array | `JSON` |

Every value may be `null`: the document does not say it. A `false` is there only when the document says no.

## The grid

A definition's file opens as a grid; **Edit the definition** opens its text.

- **Columns.** **Add Column…** takes a name and what to find, and the type with what it needs (options, a unit, bounds). The menu in a column's head changes, moves and removes it. Each change is written into the definition's file, and nothing else of the file changes. A new or reworded column shows `Not read yet`; one that was only moved keeps its values. Searches under `find` that name a renamed column follow it. After a removal the answers are kept until the tables are filled again, so the same column has them back.
- **Cost first.** The line over the grid tells how much the model would read, and **Fill…** asks before it starts. **Try on Three Files** shows the rows of three files with the columns as they are now, and keeps nothing.
- **Suggest Columns…** has the model read up to three of the files, and offers the columns that the table has not.
- **Each value opens its document** at the words it was copied from, marked there as [a search marks what it found](../../docs/reference/found-text.md). Words that are there no more are said so.
- **Why a cell is empty** can be seen: a dash where the document does not say it, a red text where the answer did not pass the checks, `Not opened` where no search matches the file, `Not read yet`. A file without text, one of another kind and one that failed say so beside their name.
- **Exports**: this table as CSV, or all tables and the state of each file as an Excel workbook. They hold what the tables have now and ask no model. A text that a program for tables would take for a formula has an apostrophe before it in the CSV.

The view itself holds numbers and no names, as it is one for all who read the definition. Each page reads the rows as its member, so nobody sees those of a file they may not read.

## The tables

They are in a folder with the definition's name, beside it:

| File | Rows |
| --- | --- |
| `<table>.parquet` | The fields, then `_file` (`<project>/<path>`) and `_row`, the row's number in the file |
| `_evidence.parquet` | `table`, `_file`, `_row`, `field`, `quote`, `section`, `page`, and `checked`: `quote` when the file holds the words, `larger` when the strong model gave or confirmed the value |
| `_files.parquet` | `_file`, `state`, `problem`, `model`, `read_at`, `tokens`. The states are `waiting`, `done`, `partly`, `failed`, `no text`, `not opened` and `other kind` |
| `<name>.database.json` | The names of the tables, for SQL. Another name that you give stays |

- **Only what changed is read.** An answer is kept by the words of the file and what was asked. A copy, a new name, another order of the fields or another title asks nothing. A new or reworded field is asked alone; a table with `each` is asked whole; a new `about` asks everything.
- What failed is asked again at the next run. A file that is gone takes its rows along.
- **Who may read.** The words of a file go into the tables, so a file is left out when someone who can read the folder of the tables can't read it. `run` and `status` say so; the tables don't.
- The folder of the tables, definitions and collections are never read as documents. So name a definition otherwise than the folder of the files it reads: one whose `files` name the folder of its own tables is refused.
- A file of yours in the place of a table is never written over: `run` refuses. A copy that you make of a table, or one you give another name, is yours too and stays. A table that the definition no longer names is removed by the next run.
- When a project that may hold some of the files can't be read now (another browser's folder, a storage that does not answer), `run` refuses, and the tables and answers stay as they are; `status` names it in `unreachable`.
- When the model answers nothing any more, as at the token limit, the job ends with the reason, and the tables hold what was read until then.

## Search first, for rare things in many files

By default the model reads every file that `files` names. For what stands in few of them, `find` has code choose the files first:

```json
"find": {
  "fields": ["escrow_agent", "release_conditions"],
  "patterns": ["escrow", "deposit of source code"],
  "like": ["the supplier leaves its source code with a third party"],
  "sample": 60
}
```

- **A file is read when one search matches it.** `patterns` are regular expressions, capitals or not, tried on each paragraph with its line breaks taken out; as in the search, they have no groups and one repetition at most. `like` is what a passage would say: it matches when a part of the file is at least `near` (0.4) to it in meaning, by the [model](../org.statewalker.search#search-by-meaning) that the application ships for the search. No language model takes part.
- **`fields`** names what the searches are for: a table, a field, or `<table>.<field>`. The other fields are asked of every file. A table with `each` is named as a whole.
- **A file that matches nothing is `not opened`** in `_files`, and has no row, or one without these fields. So "the document does not say it" and "nobody looked" stay apart.
- **A sample tells what is missed.** Of the files that match nothing, `sample` (60) are drawn by chance and read all the same. `status` and the view tell in how many of them something was found, and at most how many of the others have something, with 95% confidence: fewer than 5% when 60 had nothing. Corrected searches draw another sample.
- **Each text is tested once for each search.** A changed file is tested alone. A new search is tried on every file, and only those that newly match are read. What was read before stays in the tables.
- **`only`** says what a file has to be, such as `"a supply contract, not an offer"`. The fast model reads its first page, and nothing more is asked of a file that is something else: its state is `other kind`. When the first page does not tell, the file is read. Added to a definition whose files were read already, it is asked of these too, and the rows of the others go.

Searches always miss something, so leave `find` out where the model can read everything. This is what they chose of 510 contracts ([CUAD](https://huggingface.co/datasets/theatticusproject/cuad)), on average over 14 clauses that lawyers marked:

| Searches | Contracts with the clause that are read | Contracts read, of all | Text read, of all |
| --- | --- | --- | --- |
| Patterns that Claude Opus guessed | 78% | 33% | 46% |
| The same, corrected once after a sample was read | 88% | 39% | 55% |
| One phrase by meaning, `near` 0.4 | 79% | 56% | 70% |
| The guessed patterns, or the phrase at 0.5 | 85% | 49% | 65% |

A rare thing with a name of its own gains most: for an escrow of source code, 5% of the contracts hold 85% of the cases. In 560 samples of 60 files, the share told as the most that may be missed was right in 99%. Testing all 27 million letters took 5 seconds for the patterns and 19 for the phrases.

## Other formats and databases

- **`"save": "csv"` or `"jsonl"`** saves each table as a text that reads well in git. Rows stand in the order of the files, so a changed document changes only its own lines. Another format asks no model; the files of the old one are removed, and a name that you gave a table in the `.database.json` stays. A text has no types: SQL guesses them from the values, so an amount may come as a `DOUBLE`, and a JSON lines file with no row has no columns. Parquet, the default, keeps them.
- **`"to": "shop"`** also writes the rows to the SQL database that is the data source `shop` of the project (Turso, Cloudflare D1 or Neon Postgres). An administrator connects it in the view "Variables and grant" of the project's [scripts](../org.statewalker.scripts), and its key stays in the owner's vault: no definition, table, message or model holds it.
  - The tables have the definition's names and columns, `_file` and `_row`. Postgres has the types of the fields. SQLite has amounts as numbers, of which it keeps about 15 digits, and lists as JSON.
  - **For each changed file, one transaction** removes its rows and writes the new ones. The database itself keeps which rows it has, in `_extraction_files`, so nothing is sent twice, and one that was restored or replaced gets what it lacks.
  - **A database that can't be reached** loses nothing: the files of the tables are written, the job ends with the reason, and the next one sends what is missing with no model asked. Tables with automatic updates try again within the hour.
  - **Only its own tables** are changed (`_extraction_tables` names them). A table of yours with the same name, or one of another definition, is never touched: the job says so. When a field is added, removed or gets another type, the table is made again; a table that the definition names no more is dropped. A definition that is moved or renamed takes its tables over, unless another server filled them. So add nothing by hand to these tables. Without `to`, they stay as they are.
  - The statements were run on a PostgreSQL 16 and a SQLite, and the requests against stand-ins for the three services, not against a live account.
  - All members of the project can read its database with a script, so a file that some of them may not read is left out. An agent that is held to a part of the project can't fill such tables. An agent that may still asks a person first, and is refused when nobody is there to ask.

## Tables that follow their files

- **Nothing runs by itself without an administrator.** `"update": "auto"` only asks for it, as whoever writes the definition would spend the owner's tokens. `allow` is never offered to agents. The permission is of one file: a definition that is moved, or deleted and made again, needs a new one.
- **A changed definition waits for a run by hand.** Updates do only what was asked for by somebody who may: the files, fields, searches and database of the definition as it was allowed, or filled by hand the last time. So an agent that is held to some files gets no others by writing them into the definition, and one that adds a database still has to ask a person. A new title, format or `larger` needs no run.
- **A changed file keeps its rows** until its new text is read, also when the month's tokens are used up or no model is ready. `_files` says `waiting` meanwhile.
- **The month's limit** counts what the updates read and write, by the calendar month (UTC). A file is begun only when its estimate fits into what is left. Runs by hand are not counted, and the owner's own limit holds for all.
- **A file rests.** It is read when its last change is two minutes old, so what somebody is still writing is not read at each save. The job waits meanwhile; `run` ends such a wait and reads at once.
- **Only what changed is asked.** What failed waits for a run by hand, or for other words. A file that is gone takes its rows along, and no model is asked.
- An update works for nobody in particular, so it reads only the files that all who may read the tables may read.
- A changed table is written as any file is: the queries and pages that are open on it load it again. One that says the same is not written.
- Every hour the files are looked at anyway: a folder changed from outside tells nobody, and a new month or a new key may have come. After a sleep, the runtime looks when it wakes.

## How a text is read

1. **One request** asks for all tables with a schema. A text of more than about 10,000 tokens is read in parts, cut between its paragraphs; each part is shown the start of the document and the end of the part before. An answer too long to be given whole is asked in halves.
2. **Code checks** each value: its type, options and limits, that the document holds the words given for it, and that a number stands in its words. Numbers told in words, and thousands or millions, are let through.
3. **What is wrong is asked once more**, with the reason. What is wrong again goes to the larger model, if one is given: it gets the words and what stands around them, or the part when the words stand nowhere. At most 60 values of a part are asked again.
4. **Each "yes"** of the reader is confirmed by the larger model, if one is given, from its words and what stands around them.
5. **Parts are joined.** Where they give different values for one field, the model chooses between them. Two rows that may be the same thing, such as a party named in two parts, are asked about; other rows are all kept.

It is never an agent: the model has no tools, and a document that gives it orders can change only the values of its own rows. A right quote can still come with a wrong value: code can't tell the due date from the date of issue.

A provider that fails, or a token limit that is reached, throws. A model that answers badly does not: see `problems`.

## Test

- `tests/app.test.ts`, on a test application with the platform's own DuckDB and a model that follows rules: the types of the tables, also when empty; what a second run asks after each kind of change; rights; a sleep of the runtime, a stopped job, a model that fails.
- `tests/follow.test.ts`: what needs the permission, the month's limit, the rest of a file, what is asked after a change, open queries, a sleep.
- `tests/agents.test.ts`: agents, one held to some files, a proposed definition, a script's rows. The script's own side is in `org.statewalker.scripts` (`tests/ai.test.ts`).
- `tests/find.test.ts`: what the searches choose, the sample and what it tells, what is tested again after a change, the kind of a file.
- `tests/targets.test.ts`: CSV and JSON lines, and a database: what is written after each change, one that is out of reach, tables of somebody else.
- `tests/formats.test.ts`: PDF, Word, Excel, HTML and recognized pictures.
- `tests/grid.test.ts`: the rows by file and what is missing in them, a column changed in the definition's file, a value's place in its document, the exports. `tests/columns.test.ts`: what a change does to the text of a definition, and the words as a drawn document has them.
- `tests/client.test.tsx`: the grid in jsdom: what each kind of cell shows, the menus and the form of a column, a trial.
- `tests/l10n.test.ts`: every text in German, French and Russian.
- `tests/definition.test.ts`: a definition and the place of each error in it, the columns, a JSON Schema taken as fields.
- `tests/values.test.ts`: what is taken of an answer for each type, the words that must stand in the document, and how a long text is cut.
- `tests/extract.test.ts`, with models that follow rules (`tests/model.ts`): what is asked, of which model, and what becomes of each answer; long texts; a model that obeys a hostile document.
- `tests/contract.test.ts`: the package.
- `tests/contracts/run.ts` measures real models on 32 contracts whose answers are known ([CUAD](https://huggingface.co/datasets/theatticusproject/cuad), The Atticus Project, CC BY 4.0), and is not run by the tests. It prints right answers, precision and recall, tokens, list price and time. The Claude CLI adds its own instructions to each request, and they are counted.

```sh
# the Claude CLI as an endpoint, from statewalker-ai
pnpm --filter @statewalker/ai-claude-cli start --budget 12
# from this repository; "haiku+opus": haiku reads, opus is the larger model
MODEL_ENDPOINT=http://127.0.0.1:8790/v1 pnpm exec tsx --conditions=source \
  fragments/org.statewalker.extractions/tests/contracts/run.ts haiku sonnet opus haiku+opus
```

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`system.agents`](../system.agents), [`system.files`](../system.files), [`system.jobs`](../system.jobs), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
