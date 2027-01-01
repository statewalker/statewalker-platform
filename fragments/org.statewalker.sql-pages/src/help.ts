// What the help says of pages made of queries. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { OpenPage } from "./api.js";

export const pagesHelp: HelpContribution = {
  topics: [
    {
      id: "sql-pages",
      group: "files",
      title: "Pages made of SQL",
      text: `**Show as a Page** in the menu of a .sql file shows its queries as a page, one after the other. They ask the database of the file's folder, else the data files beside it.

A query names a component, the next one gives its rows, and a semicolon ends each:

\`\`\`sql
select 'choice' as component, 'room' as name, 'Room' as label;
select 'All' as value union all (select distinct room from costs order by 1);

select 'number' as component, 'Spent' as title, sum(amount) as value, '€' as unit
from costs where $room in ('All', room);

select 'chart' as component, 'Spent by month' as title;
select strftime(date, '%Y-%m') as month, sum(amount) as spent
from costs where $room in ('All', room) group by 1 order by 1;
\`\`\`

- **title**: contents, level (1 to 3).
- **text**: title; each row a paragraph, contents.
- **number**: title, value, unit, contents.
- **choice**: name, label, and value for what is chosen at first; each row an option, value and label. The queries below use it as \`$name\`, and run again when another is chosen.
- **input**: name, label, kind (text, number, date or checkbox), value, placeholder. The queries below use it as \`$name\`, as it is typed: \`where contains(lower(item), lower($search))\`.
- **pages**: name, rows (how many there are) and size. \`$name\` is the page shown, from 1: \`limit 20 offset ($page - 1) * 20\`.
- **form**: action, title, contents, button; each row a field: name, label, kind (also long or hidden), value, required, placeholder, options (a list). Its button runs the action, a script \`<name>.action.ts\` of the page's project, which gets what was entered and changes the data. The page then shows them anew. Who may write in the project may send it. A table below a form begins with \`select 'table' as component;\`.
- **chart**: title, kind (bar, line, area or dot), x, y (several with commas between), by for a series of each value, stack.
- **table**: title. Rows with no component above them are a table too.
- **link**: title, link, contents. It leads to a web page or to a file of the project; another .sql file opens as a page.

A choice's value is a text where its column is one; compare a date with \`$day::date\`.

A query that fails says why in its place, with its line, and the rest of the page is shown. The queries only read. The page follows when its file or its data change: open **Query with SQL** beside it to write it.`,
      keywords: [
        "sql",
        "page",
        "form",
        "search",
        "data action",
        "dashboard",
        "report",
        "chart",
        "number",
        "choice",
        "sqlpage",
      ],
      commands: [OpenPage.id],
      order: 83,
    },
  ],
};
