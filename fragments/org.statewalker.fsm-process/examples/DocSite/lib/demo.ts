// The scripted stand-ins' material (scripted/ and examples/agent.json): a table of contents for
// a made-up version-control library, so the process runs with no model. Its pages are written by
// DocSection's stand-ins; one tutorial links a heading the command reference lacks, which the
// link check finds and the review sends back.
import type { TocItem } from "./site.ts";

export const DEMO_TOC: TocItem[] = [
  {
    id: "architecture",
    title: "Architecture overview",
    topic: "architecture",
    prompt:
      "Explain the layers of the library and how they depend on each other. Start from ARCHITECTURE.md.",
  },
  {
    id: "storage",
    title: "Objects and storage",
    topic: "architecture",
    prompt: "Explain how objects, packs and refs are stored. Read docs/storage.md.",
  },
  {
    id: "howto-commit",
    title: "How to commit and branch",
    topic: "how-to",
    prompt: "Show how to stage files, commit and create a branch. Read README.md.",
  },
  {
    id: "howto-sync",
    title: "How to sync with a remote",
    topic: "how-to",
    prompt: "Show how to fetch from and push to a remote. Read docs/transport.md.",
  },
  {
    id: "tutorial-first-repo",
    title: "Tutorial: your first repository",
    topic: "tutorial",
    prompt: "Walk from an empty folder to a first commit, step by step. Read README.md.",
  },
  {
    id: "tutorial-browser",
    title: "Tutorial: a repository in the browser",
    topic: "tutorial",
    prompt: "Walk through running a repository in a browser tab on OPFS. Read docs/browser.md.",
  },
  {
    id: "commands",
    title: "Command reference",
    topic: "commands",
    prompt:
      "List the commands and scripts with their options. Read package.json and the CLI's README.",
  },
  {
    id: "agents",
    title: "Using it with agents",
    topic: "agents",
    prompt:
      "Explain the agent instructions and how an agent works in the repository. Read CLAUDE.md.",
  },
];

export const DEMO_INVENTORY = [
  "README.md",
  "ARCHITECTURE.md",
  "CLAUDE.md",
  "package.json",
  "docs/storage.md",
];

/** The overview page the stand-in writes. */
export function demoOverview(project: string, pages: { id: string; title: string }[]): string {
  return [
    `# ${project}`,
    "",
    `${project} is a version-control library that runs wherever JavaScript does. These pages`,
    "explain how it is built, walk through its common tasks, and list its commands.",
    "",
    "## Contents",
    "",
    ...pages.map((p) => `- [${p.title}](${p.id}.md)`),
    "",
    "## Where to start",
    "",
    `- A newcomer: [${pages[0]?.title}](${pages[0]?.id}.md), then the tutorials.`,
    "",
  ].join("\n");
}

/** The review the stand-in gives: every page with a broken link goes back. */
export function demoReview(broken: { page: string; link: string; why: string }[]) {
  const ids = [...new Set(broken.map((b) => b.page.replace(/\.md$/, "")))].filter(
    (id) => id !== "index",
  );
  const sendBack = ids.map((id) => ({
    id,
    reason: broken
      .filter((b) => b.page === `${id}.md`)
      .map((b) => `The link ${b.link} is broken (${b.why}): link the page itself.`)
      .join(" "),
  }));
  const review = [
    "## Terminology",
    "",
    "- Consistent: “repository”, “commit” and “ref” mean the same on every page.",
    "",
    "## Links",
    "",
    ...(broken.length
      ? broken.map((b) => `- ${b.page}: ${b.link} (${b.why})`)
      : ["- None broken."]),
    "",
  ].join("\n");
  return { review, sendBack };
}
