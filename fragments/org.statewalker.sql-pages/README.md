# @statewalker/fragment.sql-pages

Pages made of queries: a `.sql` file whose queries name components is shown as a page with titles, numbers, charts, tables, a search, and forms that change the data, as in [SQLPage](https://sql-page.com). It asks the data files beside it, CSV or Excel for example. Agents read what a page shows with a command, with no page open.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.sql-pages/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `read` | Read a SQL Page | read | agent, mcp | `not-found`, `not-a-page`, `not-a-choice`, `no-engine`, `unreadable` |
| `open` | Show as a Page | read |  | `not-found`, `not-a-page` |

**View types**

`org.statewalker.sql-pages/page`

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.files/file-actions` | workspace | any |  |
| `system.files/moves` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `SqlPage`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **Show as a Page** (`open`) is in the menu of a `.sql` file. The view, one per member and file, follows the file and its data as they change. **Edit the SQL** opens the file in the editor of `org.statewalker.sql-tables`.
- `read` answers what the page shows, part by part: `{ title, content }`. It runs on the host, as the caller. `choices` gives choices, inputs and page numbers by name, and a value the page does not take is refused. A table or a chart has 50 rows unless `rows` says otherwise.
- **The queries run one after the other**, on the database of the file's folder, else on the data files there. A row with a value in the column `component` begins a component, and its other columns are the component's properties; the rows after it, of the same query or the next ones, are its content:

  | Component | Its properties | Its rows |
  | --- | --- | --- |
  | `title` | `contents`, `level` (1 to 3) | |
  | `text` | `title`, `contents` | `contents`, a paragraph each |
  | `number` | `title`, `value`, `unit`, `contents` | the same, a number each |
  | `choice` | `name`, `label`, `value` (chosen at first) | `value`, `label`, an option each |
  | `input` | `name`, `label`, `kind` (`text`, `number`, `date`, `checkbox`), `value` (at first), `placeholder` | |
  | `pages` | `name`, `rows` (how many there are in all), `size` (on a page, 20) | |
  | `form` | `action`, `title`, `contents`, `button` | a field each: `name`, `label`, `kind` (those of `input`, `long`, `hidden`), `value`, `required`, `placeholder`, `options` (a list) |
  | `chart` | `title`, `kind` (`bar`, `line`, `area`, `dot`), `x`, `y` (several with commas between), `by` (a series for each of its values), `stack` | the rows to draw |
  | `table` | `title` | its rows |
  | `link` | `title`, `link`, `contents` | the same, a link each |

  Without `x` and `y`, a chart goes along its first column and draws the columns of numbers beside it. Rows with no component above them, or that say nothing to it, are a table.
- **A choice gives `$name` a value** in the queries below it. The engine binds it as a parameter; it is never joined to the SQL. When another option is chosen, the queries that use it run again, and the others keep their answers. The value has the kind of the option's column. Dates are texts, so a query compares them with `$day::date`.
- **An input gives `$name` what is entered**, as it is typed: a text, a number, a date, or true and false. An empty number or date is null: `where $from is null or day >= $from`. **`pages` gives the number of the page shown**, from 1 to the last one, for `limit 20 offset ($page - 1) * 20`; another choice or search starts at page 1.
- **A form runs a data action**, a script `<name>.action.ts` of the page's own project ([`org.statewalker.scripts`](../org.statewalker.scripts)), which gets the fields' values by their names. A text that it answers is shown at the form; so is an error that it throws, and what was entered stays. What was sent stays in the form until the page shows the changed data. A `value` from a query fills a field, so a form changes a row as well as it adds one. Who may not write in the project sees the form disabled. An agent reads the form with `read` and runs its `action` with the command `org.statewalker.scripts/run`. A form is not shown when a query of its fields fails (one that says `name`, or `*`), for its action would miss them. Of a form that each row has, the first hidden field says which row it is. A table below a form begins with `select 'table' as component`, for a column `name` alone would be a field.
- **A query that fails says why in its place**, with its line in the file, and the rest of the page is shown. So does a component that does not exist, a `$name` that nothing above gives, and a chart that can't be drawn.
- **The queries only read.** They reach the files beside it and nothing else, with the rights of who looks at it. What comes from the data is shown as text, never as HTML. A link leads to a web or mail address, or to a file of the same project; another `.sql` file opens as a page.
- **Limits.** A page has at most 100 queries and shows at most 1,000 rows of each. For `read`, a query runs 20 s and the page 120 s at most.

## Requires

- `@statewalker/fragment.sql-tables`: the engine in the page (`./page-engine`), its `query` command for `read`, which files a `.sql` file asks (`./sources`), and how its text parts into statements (`./statements`). On a host without DuckDB a page is shown all the same, and `read` says `no-engine`.
- `@statewalker/fragment.scripts`: the command that runs a form's action (`RunScript`), and what says that data made by a script changed (`DataMade`).
- `@statewalker/system.files`: the files' content (`FileContent`) and the menu of a file (`FileActions`).
- `@statewalker/system.l10n` (`L10n`) for its texts, the runtime's `Views` for its view, and `@statewalker/system.workbench` for its help page (`HelpSource`).

## Use

`costs.sql`, beside `costs.csv`:

```sql
select 'title' as component, 'Cabin' as contents;

select 'choice' as component, 'room' as name, 'Room' as label;
select 'All' as value union all (select distinct room from costs order by 1);

select 'number' as component, 'Spent' as title, sum(amount) as value, '€' as unit
from costs where $room in ('All', room);

select 'chart' as component, 'By month' as title, 'bar' as kind;
select strftime(date, '%Y-%m') as month, sum(amount) as spent
from costs where $room in ('All', room) group by 1 order by 1;
```

With a search, pages and a form, in a project of scripts whose `supplies.csv.ts` makes the table and whose `supplies.action.ts` changes it:

```sql
select 'input' as component, 'search' as name, 'Search' as label;
select 'pages' as component, 'page' as name, 20 as size, count(*) as rows
from supplies where contains(lower(item), lower($search));

select item, amount from supplies where contains(lower(item), lower($search))
order by item limit 20 offset ($page - 1) * 20;

select 'form' as component, 'supplies.action.ts' as action, 'Something is missing' as title;
select 'item' as name, 'What' as label, true as required;
select 'amount' as name, 'How many' as label, 'number' as kind, 1 as value;
```

```ts
const file = "resource://notes/cabin/costs.sql";
await app.run(OpenPage, { file });

const { content } = await app.run(ReadPage, { file, choices: { room: "Kitchen" } });
// [{ type: "title", text: "Cabin", … }, { type: "choice", name: "room", value: "Kitchen", … },
//  { type: "number", numbers: [{ title: "Spent", value: 720.5, unit: "€" }], … }, …]
```

## Architecture

- `src/page.ts` runs a page: it parts the file into statements, asks them in turn through a function it is given, and makes the parts (`Block`, in `src/api.ts`) of their rows. The view gives it the page's engine, `read` the `query` command.
- `client/page.tsx` reads the files, runs the page and keeps what is chosen as the view's state; `client/blocks.tsx` draws the parts with the platform's components, `client/entries.tsx` the inputs, the page numbers and the forms. `src/links.ts` says where a link may lead, and which script a form may name.

## Test

- `tests/page.test.ts`: each component, from its own row and from the rows after it; choices; problems in their place; what runs again.
- `tests/links.test.ts`: where links lead, and those that lead nowhere.
- `tests/commands.test.ts` (Node and inside workerd): a page read, with another choice; writing refused; a stranger refused; the menu's action and the view.
- `tests/client.test.tsx`: the page drawn, a choice, the file changed, text that looks like HTML, files that can't be read.
- `tests/changes.test.tsx`: files that change while they are read or asked, a search as it is typed, a form sent, refused and failed.
- `tests/actions.test.ts` (inside workerd): a form that adds a row and changes one, a file that an action writes, an open page told, a reader refused.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the commands' contracts; every text in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
