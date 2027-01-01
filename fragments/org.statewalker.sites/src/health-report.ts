// The report of a site's health, `_health.md` of its folder: each proposal a line to tick.
// The same line, without its marks, is what an agent reads of it (`status`).

import { linkTo } from "./addresses.js";
import { CONTENTS, type Contents, KEPT_BY_SITE, REPORT } from "./contents.js";
import type { ClaimProposal, LinkProposal, Proposal, TopicProposal } from "./health.js";
import type { SiteNow } from "./measuring.js";
import { escaped, quoteOf, unescaped } from "./page.js";
import type { Say } from "./texts.js";

const titleIn = (contents: Contents, file: string) =>
  contents.pages.find((p) => p.file === file)?.title ?? file;
const linkIn = (contents: Contents, file: string) =>
  `[${escaped(titleIn(contents, file))}](${encodeURIComponent(file)})`;

/** A proposal in words. */
export function wordsOf(p: Proposal, contents: Contents, say: Say): string {
  const title = (file: string) => titleIn(contents, file);
  if (p.kind === "topic")
    return say("health.topic", { title: p.title, description: p.description });
  if (p.kind === "link")
    return say("health.link", { a: title(p.a), b: title(p.b), reason: p.reason });
  return say("health.claim.text", { page: title(p.file), text: p.text, now: p.now });
}

/** Its line in the report, by which its tick is found again. */
function lineOf(p: Proposal, contents: Contents, say: Say): string {
  const link = (file: string) => linkIn(contents, file);
  if (p.kind === "topic")
    return say("health.topic", { title: escaped(p.title), description: escaped(p.description) });
  if (p.kind === "link")
    return say("health.link", { a: link(p.a), b: link(p.b), reason: escaped(p.reason) });
  return say("health.claim", {
    page: link(p.file),
    text: escaped(p.text),
    now: escaped(p.now),
  });
}

/** The proposals ticked in a report. */
export function ticksIn(
  report: string,
  { contents, say }: Pick<SiteNow, "contents" | "say">,
  proposals: readonly Proposal[],
): string[] {
  const ticked = new Set(
    [...report.matchAll(/^- \[[xX]\] (.*)$/gm)].map((m) => unescaped((m[1] as string).trimEnd())),
  );
  return proposals
    .filter((p) => ticked.has(unescaped(lineOf(p, contents, say).trim())))
    .map((p) => p.id);
}

export function renderHealth(o: {
  title: string;
  folder: string;
  contents: Contents;
  proposals: readonly Proposal[];
  /** The pages no other leads to, or would. */
  alone: readonly { file: string }[];
  /** The pages not written yet, each with why. */
  waiting: readonly { file: string; title: string; why: string }[];
  /** When it was checked to the end. */
  at?: number;
  ticked: ReadonlySet<string>;
  say: Say;
}): string {
  const { contents, folder, proposals, say } = o;
  const file = (path: string) => `[${escaped(path)}](${linkTo(folder, path)})`;
  const item = (p: Proposal, ...more: string[]) =>
    [`- [${o.ticked.has(p.id) ? "x" : " "}] ${lineOf(p, contents, say)}`, ...more].join("  \n  ");
  const topics = proposals.filter((p): p is TopicProposal => p.kind === "topic");
  const links = proposals.filter((p): p is LinkProposal => p.kind === "link");
  const claims = proposals.filter((p): p is ClaimProposal => p.kind === "claim");
  const blocks = [
    `# ${escaped(say("health.title", { site: o.title }))}`,
    `[${escaped(o.title)}](${CONTENTS}), [${REPORT}](${REPORT})`,
    say(proposals.length ? "health.text" : "health.none"),
    o.at === undefined
      ? say("health.unchecked")
      : say("health.checked", {
          at: new Date(o.at).toISOString().slice(0, 16).replace("T", " "),
        }),
  ];
  if (topics.length)
    blocks.push(
      `## ${say("health.topics")}`,
      say("health.topics.text"),
      topics
        .map((p) => item(p, say("health.files", { files: p.files.map(file).join(", ") })))
        .join("\n"),
    );
  if (links.length)
    blocks.push(
      `## ${say("health.links")}`,
      say("health.links.text"),
      links.map((p) => item(p)).join("\n"),
    );
  if (claims.length)
    blocks.push(
      `## ${say("health.claims")}`,
      claims
        .map((p) => item(p, escaped(p.reason), `${file(p.path)}: “${escaped(quoteOf(p))}”`))
        .join("\n"),
    );
  if (o.waiting.length)
    blocks.push(
      `## ${say("health.pages")}`,
      say("health.pages.text"),
      o.waiting.map((w) => `- ${escaped(w.title)}: ${escaped(w.why)}`).join("\n"),
    );
  if (o.alone.length)
    blocks.push(
      `## ${say("health.alone")}`,
      o.alone.map((p) => `- ${linkIn(contents, p.file)}`).join("\n"),
    );
  if (proposals.length) blocks.push(say("health.limit"));
  blocks.push(KEPT_BY_SITE);
  return `${blocks.join("\n\n")}\n`;
}
