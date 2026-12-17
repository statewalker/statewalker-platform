// DocSite's handlers. Plan, Overview and Review are agent states (their prompts are in prompts/).
// Sections and Revise start one DocSection child per section, under fixed keys, so running them
// again after a reload starts no second child; the engine runs at most three at once (the
// manifest's limits.concurrency). The others write the site's files from what the children shared.
import { checkLinks, pagePath, sharedPath, type TocItem } from "../../lib/site.ts";

type Shared = { read(path: string): Promise<{ content: string; version: string } | undefined> };
type Files = {
  read(path: string): Promise<string | undefined>;
  write(path: string, content: string): Promise<void>;
};
type Context = {
  variables: Record<string, unknown> & {
    toc?: TocItem[];
    source?: string;
    project?: string;
    inventory?: string[];
    toRevise?: { id: string; reason: string }[];
    round?: number;
  };
  files: Files;
  shared: Shared;
  spawn(key: string, request: { process: string; parameters?: Record<string, unknown> }): unknown;
  form(
    id: string,
    overrides?: { message?: string; display?: { kind: "file"; path: string; label?: string } },
  ): unknown;
};

const contentsOf = (toc: TocItem[]) => toc.map(({ id, title }) => ({ id, title }));

export function Sections(ctx: Context) {
  const { toc = [], source, project } = ctx.variables;
  for (const section of toc) {
    ctx.spawn(`section-${section.id}`, {
      process: "DocSection",
      parameters: { section, source, project, contents: contentsOf(toc) },
    });
  }
}

export async function Revise(ctx: Context) {
  const { toc = [], toRevise = [], round = 1, source, project } = ctx.variables;
  for (const { id, reason } of toRevise) {
    const section = toc.find((s) => s.id === id);
    if (!section) continue;
    const previous = (await ctx.shared.read(sharedPath(id, "md")))?.content;
    ctx.spawn(`revise-${round}-${id}`, {
      process: "DocSection",
      parameters: {
        section,
        source,
        project,
        contents: contentsOf(toc),
        reason,
        ...(previous ? { previous } : {}),
      },
    });
  }
}

export async function Assemble(ctx: Context) {
  const toc = ctx.variables.toc ?? [];
  for (const { id, title } of toc) {
    const shared = await ctx.shared.read(sharedPath(id, "md"));
    const text = shared?.content ?? `# ${title}\n\n_This section was skipped._\n`;
    if ((await ctx.files.read(pagePath(id))) !== text) await ctx.files.write(pagePath(id), text);
  }
  ctx.variables.pages = toc.map(({ id, title }) => ({ id, title, path: pagePath(id) }));
}

export async function CheckLinks(ctx: Context) {
  const toc = ctx.variables.toc ?? [];
  const pages: Record<string, string> = {};
  const known = new Set(ctx.variables.inventory ?? []);
  pages["index.md"] = (await ctx.files.read("site/index.md")) ?? "";
  for (const { id } of toc) {
    pages[`${id}.md`] = (await ctx.files.read(pagePath(id))) ?? "";
    const meta = (await ctx.shared.read(sharedPath(id, "json")))?.content;
    for (const path of meta ? ((JSON.parse(meta).sources as string[]) ?? []) : []) known.add(path);
  }
  ctx.variables.links = checkLinks(pages, known);
}

export function Approve(ctx: Context) {
  ctx.form("publish", {
    message: `Publish the ${ctx.variables.project} documentation site?`,
    display: { kind: "file", path: "site/index.md", label: "The overview page" },
  });
}
