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

The tables appear in a folder beside it, as Parquet files with a database that names them, so a query, a query page or a notebook can use them by name. Each row says which file it comes from, _evidence holds the exact words behind each value, and _files says how each file stands.

They are Parquet files, which keep the types. With "save": "csv" or "jsonl" they are texts that read well in git, and another format asks no model. With "to": "shop" the rows also go to the SQL database that is the data source “shop” of the project.

The fast model reads each text once. Fill the tables again after a change: only files with another text are read, and only for the fields that were added or reworded. With "larger": true the strong model also confirms each yes and helps where an answer fails the checks.

For rare things in many files, searches under "find" choose the files that the model reads. Some of the others are read all the same as a sample, and the view says how much is missed at most. The assistant writes and corrects these searches for you.

Double-click the file to see how its tables stand. With "update": "auto" they follow their files, once an administrator allows it there and says how many tokens a month may take: a changed file is read when nobody has written in it for two minutes.

A value the file does not say stays empty. A right quote can still come with a wrong value, so look at a few rows before you rely on them.`,
      keywords: ["extract", "extraction", "table", "fields", "parquet", "structured data"],
      order: 78,
    },
  ],
};
