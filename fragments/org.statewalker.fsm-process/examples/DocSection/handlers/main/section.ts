// DocSection's handlers. Gather and Draft are agent states (prompts/). Check reads the draft,
// and shares it with the site (shared sections/<id>.md and .json) once it passes, or on its second
// draft whatever it holds; Stuck asks a person what to do after an agent failed.
import { problemsOf, type Section, sharedPath, sourcesOf } from "../../lib/section.ts";

type Shared = {
  read(path: string): Promise<{ content: string; version: string } | undefined>;
  write(path: string, content: string, options?: { version?: string }): Promise<string>;
};
type Context = {
  visit: number;
  variables: Record<string, unknown> & { section?: Section; sources?: string[] };
  files: { read(path: string): Promise<string | undefined> };
  shared: Shared;
  form(id: string, overrides?: { message?: string }): unknown;
};

/** Writes a shared file unless it already holds `content`: running it again changes nothing. */
async function share(shared: Shared, path: string, content: string) {
  const now = await shared.read(path);
  if (now?.content === content) return;
  await shared.write(path, content, now ? { version: now.version } : undefined);
}

export async function Check(ctx: Context) {
  const section = ctx.variables.section as Section;
  const text = (await ctx.files.read("section.md")) ?? "";
  const problems = problemsOf(section, text);
  const keep = problems.length === 0 || ctx.visit >= 2;
  if (keep) {
    const sources = [...new Set([...(ctx.variables.sources ?? []), ...sourcesOf(text)])];
    await share(ctx.shared, sharedPath(section.id, "md"), text);
    await share(
      ctx.shared,
      sharedPath(section.id, "json"),
      JSON.stringify({ id: section.id, title: section.title, sources }),
    );
  }
  ctx.variables.check = { problems, shared: keep };
}

export function Stuck(ctx: Context) {
  const section = ctx.variables.section as Section;
  ctx.form("recover", { message: `"${section.title}": the agent failed. What now?` });
}
