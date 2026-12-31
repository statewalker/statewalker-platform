// What an agent reads of the sites, as a skill: how a wiki written from files is started, kept and
// added to; what every session is told is only what would break one. How cells and their data are written is the notebooks' own guide.

import type { AgentSkill } from "@statewalker/fragment.assistant/api";
import {
  AddPage,
  BuildSite,
  CheckSite,
  DecideProposals,
  EditContents,
  ListSites,
  NewSite,
  SiteStatus,
  WriteSite,
} from "./api.js";

/** Told at every turn: an agent that did not read the skill must not do it either. */
export const INSTRUCTIONS =
  "Do not write or change the pages of a site (a folder with a contents.md) with file commands: a page changed by hand is no longer kept up to date.";

const GUIDE = [
  "A site is a wiki written from files a person chose: a folder with a contents.md (its topics, and the files it reads) and Markdown pages whose every statement links the words of a file and was checked against them.",
  "Do not write or change its pages with file commands: a page changed by hand is no longer kept up to date.",
  `- What there is, and what is out of date, failed or missing: ${ListSites.id}, then ${SiteStatus.id}. A file changed a moment ago shows there once the files have rested for some minutes; ${WriteSite.id} looks at them now.`,
  `- Start one: ${NewSite.id} with "from" (a folder), "name", "sources" and "write": true.`,
  `- Bring it up to date: ${WriteSite.id}. One page again: its "uri" with "page": true, and a "remark" on what to do otherwise. Both answer a job, and pages come as it goes on.`,
  `- Change its topics or its files: ${EditContents.id}, with "at" as ${SiteStatus.id} names the topic.`,
  `- A wiki that explains a repository of code: ${NewSite.id} from its folder, with "!**/tests/**" and what is generated among the "sources". A file .devin/wiki.json there chooses its pages. Its structure is what ${SiteStatus.id} answers, its pages are files to read, and each source on them names a file, its lines and its commit.`,
  `- Keep an answer, or anything else written: ${AddPage.id}. Give for each source the exact words of the file, copied letter by letter from what you read, and name them in the text as [1], [2]. When it says that a file does not hold the words, read the file again; never leave the source out.`,
  `- Keep it well: ${CheckSite.id} looks for what it lacks, and changes no page. Its proposals are the "proposals" of ${SiteStatus.id}: tell the person what each would do, and settle those they decide on with ${DecideProposals.id}. A new file that fits no topic is proposed as one the same way. "site-log.md" tells what was read, written and decided, when and by whom.`,
  `- A website with a menu, a search and charts of the site's tables, to preview and deploy: ${BuildSite.id}.`,
].join("\n");

export const SKILL: AgentSkill = {
  name: "sites",
  description:
    "a site is a wiki written from files a person chose, every statement linked to the words of a file. Read this before you start one, write or correct its pages, keep an answer in it, or build it as a website.",
  text: GUIDE,
};

/** What an agent has at hand without a search. */
export const TOOLS = [ListSites, SiteStatus, WriteSite, AddPage].map(({ id }) => id);
