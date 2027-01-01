// How a script is written, for an agent (statewalker/statewalker-root#1153): a skill, read
// before it writes one, in this application and over MCP alike.

import type { AgentSkill } from "@statewalker/fragment.assistant/api";
import { Build, ListProblems, NewProject } from "@statewalker/fragment.build/api";
import { WriteFile } from "@statewalker/system.files/api";
import {
  ID,
  ListSources,
  NOTES_TEMPLATE,
  ReadGrant,
  RunScript,
  SetPage,
  SetSchedule,
} from "./api.js";

export const GUIDE = `# Scripts

A script is a TypeScript file of a project, with a default export that is a function. It runs on the platform, in a Worker of its own.

1. The project. Take one that the list of scripts knows, or make one: ${NewProject.id} with a name and the template ${NOTES_TEMPLATE} makes one with a page, a schedule and a table to start from (${ID}/api: a small JSON API); for an empty one write \`<folder>/.project/manifest.json\` with {"name": "tools", "natures": ["${ID}"]}.
2. The file. Write it beside the manifest or under it with ${WriteFile.id} (uri: resource://<storage>/<folder>/digest.ts):

\`\`\`ts
import type { ScriptContext } from "@statewalker/fragment.scripts/api";

export default async (input: { city?: string }, { sql, blobs, files, call, vars }: ScriptContext) => {
  await sql("create table if not exists seen (city text, at integer)");
  await sql\`insert into seen values (\${input?.city ?? "Paris"}, \${Date.now()})\`;
  console.log("kept");
  return await sql("select * from seen order by at desc limit 10");
};
\`\`\`

3. Run: ${RunScript.id} with \`file\` and \`input\`. It builds what changed, then answers the state, the answer as JSON, the log, and the error with its file and line. Read them, correct the file and run again until it does what was asked. \`outdated\` in the answer: the files do not build, and the last version that did was run: ${ListProblems.id} tells why.
4. A schedule, a page and a deployment take the version built last without a problem. ${Build.id} builds one without a run.

What it has:
- \`input\`, JSON. Its answer is JSON too. \`fetch\` reaches public addresses. Packages of npm are imported by name; put them in package.json with a version.
- \`sql(statement, ...values)\` or a template: the project's SQLite database, shared by its scripts. It answers rows. \`sql.batch([[statement, ...values], …])\` is one transaction.
- \`blobs.get(key)\` (a Response or undefined), \`put(key, value)\`, \`delete(key)\`, \`list(prefix)\`.
- \`files.read(path)\` (a Response or undefined) and \`files.list(folder)\`: the project's files, paths from its folder, no name that begins with a dot.
- \`files.write(path, value)\`, \`files.delete(path)\` and \`call(commandId, input)\` need the project's grant. ${ReadGrant.id} tells it. Only a person changes it: say what the script needs, and why.
- \`vars.NAME\`: the project's variables, names in capitals. Only a person sets them, a secret above all: never ask for the value of a secret, never write one in a file. Say which variable to set in the view "Scripts' Variables and Grant". The script must write the name as it is (\`vars.API_KEY\`).
- \`ai\`: the owner's language model. \`ai.text(prompt, {system})\` answers a text; \`ai.data(prompt, schema, {system})\` data of a JSON Schema of an object; \`ai.ask("docs", question)\` answers {text, sources} from the documents of a folder or of a collection of the project, where [1] in the text is the first source; \`ai.extract("invoices/**/*.pdf", [{name: "total", type: "decimal", description: "…"}], {each, about})\` answers {rows, problems, leftOut}, typed rows from documents, each with \`_file\`: what was read is kept, so a run that ended at its time goes on with the next. Write \`"ai": true\` under \`"scripts"\` in the manifest; then only a person allows it, in the same view, with a limit of tokens: ${ReadGrant.id} tells it. It refuses past the limit: catch that where a page answers. A cell of a notebook never has it: it asks the project's page with \`fetch\`.
- \`sources.NAME\`: the project's data sources; ${ListSources.id} tells their names and kinds. Prefer one to a key in a variable. A service has \`fetch(path, init)\`, under its address, with its key added; a database has \`sql(statement, ...values)\` or a template, which answers rows, in its own SQL; a folder has \`read(path)\`, \`list(folder)\`, \`write(path, value)\` and \`delete(path)\`. Only a person connects one, in the same view: say its name, its kind and why, and never ask for its key.

Limits: a run ends after the time that the settings say (a minute by default). Nothing stays in memory between runs: keep it in \`sql\` or \`blobs\`.

A schedule: ${SetSchedule.id} with \`every\`, "15 minutes" or a cron expression of five fields, and \`timeZone\`. The person is asked first. The script then gets {"lastRunAt": …} as its input. Run it by hand before.

A data file: a script named after one makes it. \`data/weather.json.ts\` makes \`data/weather.json\`, which the pages of the project (notebooks above all) read as a file: \`FileAttachment("data/weather.json").json()\`. What it returns is the file, a text, bytes or a Response as they are, anything else as JSON, up to 10 MB. It gets {"lastRunAt": …}, runs when a page needs data that is missing or made by older code, by \`run\`, and by a schedule; a failure keeps the last good data and is a problem. Prefer it to a script that writes the file into the project.

A data action: a script named \`<name>.action.ts\` changes data, and a form of a page made of queries (a \`.sql\` file shown as a page) may run it. Its input is the form's fields by name, \`{ item: "Nails", amount: 3 }\`: check them. Change the data with \`sql\`, \`blobs\`, \`files\` or \`sources\`, answer a short text that the person is shown, and throw an Error with the reason when nothing was done. Afterwards the data of the loaders that read the project's database, blobs or sources is made again when it is asked for. So keep rows in \`sql\`, show them with a loader (\`supplies.csv.ts\`), change them with an action (\`supplies.action.ts\`).

A page: a script of the form \`export default async (request: Request, context) => new Response(…)\`, made the project's page with ${SetPage.id}. The project's members open it in the preview; you cannot. Its requests are runs, with their logs and errors. In a project whose build writes a site (notebooks, a web page), the site's files answer first and the script the rest: a cell reads rows with \`await fetch("/api/rows").then((r) => r.json())\`.
`;

export const SKILL: AgentSkill = {
  name: "scripts",
  description:
    "to automate something with code (fetch an address, work over files, keep rows, run every morning, answer requests as a small page), write a script in a project of scripts. Read this before you write or change one.",
  text: GUIDE,
};
