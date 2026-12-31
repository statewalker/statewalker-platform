// What every agent session is told of the sites: how a wiki written from files is started, kept and
// added to. How cells and their data are written is the notebooks' own guide.

import {
  AddPage,
  BuildSite,
  EditContents,
  ListSites,
  NewSite,
  SiteStatus,
  WriteSite,
} from "./api.js";

export const INSTRUCTIONS = [
  "A site is a wiki written from files a person chose: a folder with a contents.md (its topics, and the files it reads) and Markdown pages whose every statement links the words of a file and was checked against them.",
  "Do not write or change its pages with file commands: a page changed by hand is no longer kept up to date.",
  `- What there is, and what is out of date, failed or missing: ${ListSites.id}, then ${SiteStatus.id}. A file changed a moment ago shows there once the files have rested for some minutes; ${WriteSite.id} looks at them now.`,
  `- Start one: ${NewSite.id} with "from" (a folder), "name", "sources" and "write": true.`,
  `- Bring it up to date: ${WriteSite.id}. One page again: its "uri" with "page": true, and a "remark" on what to do otherwise. Both answer a job, and pages come as it goes on.`,
  `- Change its topics or its files: ${EditContents.id}, with "at" as ${SiteStatus.id} names the topic.`,
  `- Keep an answer, or anything else written: ${AddPage.id}. Give for each source the exact words of the file, copied letter by letter from what you read, and name them in the text as [1], [2]. When it says that a file does not hold the words, read the file again; never leave the source out.`,
  `- A website with a menu, a search and charts of the site's tables, to preview and deploy: ${BuildSite.id}.`,
].join("\n");

/** What an agent has at hand without a search. */
export const TOOLS = [ListSites, SiteStatus, WriteSite, AddPage].map(({ id }) => id);
