// What the help says of scripts. English here; the other languages are the sidecar's, under `help.*`.

import { NewProject } from "@statewalker/fragment.build/api";
import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  ACCESS_TYPE,
  DATA_TYPE,
  RunFile,
  SCRIPTS_TYPE,
  ShowAccess,
  ShowData,
  ShowScripts,
} from "./api.js";

export const scriptsHelp: HelpContribution = {
  groups: [{ id: "scripts", title: "Scripts", order: 25 }],
  topics: [
    {
      id: "scripts",
      group: "scripts",
      order: 10,
      title: "Run code of your own",
      text: `A **script** is a TypeScript file of a project whose default export is a function. It runs here, with nothing to install.

- **New Project…** in the File menu, under New, makes a project that runs. Start from **Scripts** for a page, a script with a schedule and the table they share, or from **Small API** for requests answered with JSON.
- Save a file and its new version is in use. A version with a mistake is not used: the mistake is in Problems, and the last good version goes on.
- **Run** in the Scripts view runs the script with the input you give. Each run keeps its answer, its log and its error, whose place opens the file.
- **Versions** lists the last ones. **Use** goes back to one.

A run ends after the time set in the settings, under Scripts.`,
      keywords: ["code", "typescript", "function", "automation", "log", "error", "npm", "template"],
      views: [SCRIPTS_TYPE],
      commands: [NewProject.id, ShowScripts.id, RunFile.id],
    },
    {
      id: "schedule",
      group: "scripts",
      order: 20,
      title: "Run a script by itself",
      text: `In the Scripts view, open a script and write when it runs: \`15 minutes\`, \`2 hours\`, or a cron expression as \`0 8 * * 1-5\` (at 8:00, Monday to Friday) with its time zone. Then press **Start**.

- **Pause** stops it and keeps it. A copied project starts with its schedules paused.
- When it starts to fail, you are told once.
- What was missed while the application was off runs once.
- When the application runs in a browser tab, schedules run while that tab is open.`,
      keywords: ["cron", "timer", "daily", "hourly", "repeat", "pause", "morning"],
      views: [SCRIPTS_TYPE],
      commands: [ShowScripts.id],
    },
    {
      id: "page",
      group: "scripts",
      order: 30,
      title: "A script as a page",
      text: `One script of a project can answer requests: turn on **It answers the project's requests** and press **Open the page**. The function gets a \`Request\` and answers a \`Response\`.

The members of this workspace open the page, and nobody else: it has no public address. Whoever may only read the project can look at the page, and send nothing with it.`,
      keywords: ["website", "http", "form", "hono", "preview", "webhook"],
      views: [SCRIPTS_TYPE],
      commands: [ShowScripts.id],
    },
    {
      id: "made",
      group: "scripts",
      order: 35,
      title: "A script as a data file",
      text: `A script named after a data file makes that file: \`data/weather.json.ts\` makes \`data/weather.json\`. A notebook reads it as any other file, with \`FileAttachment("data/weather.json")\`.

What the function returns is the file: a text, bytes or a \`Response\` as they are, anything else as JSON. It runs when a page asks for data that is not there or that older code made, when you run it, and by its schedule. When it fails, pages keep the last good data and Problems tells why.`,
      keywords: ["data loader", "notebook", "json", "csv", "FileAttachment", "refresh"],
      views: [SCRIPTS_TYPE],
      commands: [ShowScripts.id],
    },
    {
      id: "data",
      group: "scripts",
      order: 40,
      title: "What scripts keep",
      text: `The scripts of a project share a database (\`sql\`) and files of their own (\`blobs\`). The view **Scripts' Data** shows both: click a table for its rows, write a query, download or delete a blob.

- The data stays with the project when you rename or move its folder here.
- A copy of a project starts with none. **Copy the data** in the view takes that of another project.
- **Erase all data…** is for good.`,
      keywords: ["database", "sqlite", "table", "query", "storage", "rename", "copy"],
      views: [DATA_TYPE],
      commands: [ShowData.id],
    },
    {
      id: "access",
      group: "scripts",
      order: 50,
      title: "What scripts may do",
      text: `A script reads the files of its own project and reaches public addresses. In the view **Scripts' Variables and Grant**:

- **Variables** are read as \`vars.NAME\`. A **secret** is kept in the owner's vault, never in the project.
- An administrator can let the scripts write in one folder, and run the commands ticked.
- A **data source** is a web service, a SQL database or a folder of a storage, which scripts use as \`sources.NAME\`. An administrator connects it, and its key reaches no script.

Whoever may change the scripts uses all of this, secrets included. An agent can write and run scripts, but it can't change the variables, the data sources or the grant, and it asks before it sets a schedule.`,
      keywords: [
        "secret",
        "key",
        "password",
        "vault",
        "permission",
        "agent",
        "environment",
        "database",
        "api",
      ],
      views: [ACCESS_TYPE],
      commands: [ShowAccess.id],
    },
  ],
};
