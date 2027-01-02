// What the help says of the tables made from files. English here; the other languages are the
// sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const extractionsHelp: HelpContribution = {
  topics: [
    {
      id: "extractions",
      group: "files",
      title: "Tables from files",
      text: `A file whose name ends with .extraction.json names some files and describes what to find in them: tables, and their fields with a type and a description. Right-click it and choose Fill Tables…: you are told first how many files the model has to read, and about how much text that is.

**New Table from Files…** in the File menu, or **New Table from These…** in the menu of files and folders, asks what to find in each and writes such a file for you. This is one, to copy and change:

\`\`\`json
{
  "title": "Offers",
  "files": ["notes/offers/*.pdf"],
  "tables": {
    "offers": {
      "fields": [
        { "name": "who", "type": "text", "description": "Who makes the offer" },
        { "name": "price", "type": "decimal", "description": "The total price, tax included" },
        { "name": "date", "type": "date", "description": "The date of the offer" },
        { "name": "days", "type": "integer", "description": "How many days the work takes" }
      ]
    }
  }
}
\`\`\`

A path under "files" begins with the project's name. The types are text, integer, decimal, boolean, date, datetime, and choice with its "options".

The tables appear in a folder beside it, as Parquet files with a database that names them, so a query, a query page or a notebook can use them by name. Each row says which file it comes from, _evidence holds the exact words behind each value, and _files says how each file stands.

They are Parquet files, which keep the types. With "save": "csv" or "jsonl" they are texts that read well in git, and another format asks no model. With "to": "shop" the rows also go to the SQL database that is the data source “shop” of the project.

The fast model reads each text once. Fill the tables again after a change: only files with another text are read, and only for the fields that were added or reworded. With "larger": true the strong model also confirms each yes and helps where an answer fails the checks.

For rare things in many files, searches under "find" choose the files that the model reads. Some of the others are read all the same as a sample, and the view says how much is missed at most. The assistant writes and corrects these searches for you.

Double-click the file to see its rows, one file after the other, and what reading the rest costs. A column is added with its name and what to find, and changed, moved or removed from the menu in its head. Try on Three Files shows the answers before you pay for all of them. Click a value, and its document opens at the words it was copied from. An empty cell with a dash: the file does not say it. A red one: what the model answered did not pass the checks. Not opened: no search chose the file, so nobody looked. The buttons above the grid export the tables to Excel or CSV.

With "update": "auto" they follow their files, once an administrator allows it there and says how many tokens a month may take: a changed file is read when nobody has written in it for two minutes.

A value the file does not say stays empty. A right quote can still come with a wrong value, so look at a few rows before you rely on them.`,
      keywords: [
        "extract",
        "extraction",
        "table",
        "new table",
        "compare",
        "fields",
        "parquet",
        "structured data",
      ],
      order: 78,
    },
  ],
};
