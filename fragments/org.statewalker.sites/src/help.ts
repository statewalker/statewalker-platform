// What the help says of the sites. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const sitesHelp: HelpContribution = {
  topics: [
    {
      id: "sites",
      group: "files",
      title: "A wiki written from your files",
      text: `A site is a folder of pages the assistant writes from files you choose. Each sentence has a number that shows the words of the file it comes from, and each was checked against them before the page was saved.

1. In the menu of a folder, choose **Write a Site from This Folder…**. Give a name, and check the files it reads.
2. The contents page opens: a list of topics. Add, rename or remove some, then choose **Write the Site**.
3. When a file changes, the pages that rest on it are written again. The **Sites** view, in the View menu, shows where each stands.

**verification.md** in its folder tells what was removed or written again and why, and gives sentences to check yourself.

**It keeps up**: a new file that fits none of its topics is proposed as a new one, and **Check Its Health**, in the menu of the site's folder, also proposes links between pages about the same things and statements a newer file contradicts. Tick what you want in **health-report.md**, then choose **Do What Is Ticked…** in its menu. **site-log.md** tells what was read, written and decided, when and by whom.

**Your own text** on a page stays as it is. **An answer** of the Wiki view can be kept as a page: **Add to a Site…** under it.

**A repository of code** gets a wiki in the same way: its topics follow its packages, diagrams show what imports what, and each source names its lines and its commit.

**As a website**: **Build as a Notebook Site**, in the menu of the site's folder, makes pages with a menu, a search and charts of the tables among its files. The preview shows them, and they can be deployed.`,
      keywords: ["wiki", "site", "website", "sources", "citation", "verify", "topics"],
      order: 70,
    },
  ],
};
