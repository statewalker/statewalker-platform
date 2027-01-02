// What a person may ask of the assistant about the project they work in: the first questions of a new
// chat, and the message about what is wrong in it. In their language; they read it before it is sent.

import { type Ctx, type ProjectData, pathIn } from "@statewalker/core.sdk";
import type { AgentContextScope } from "@statewalker/fragment.assistant/api";
import { BuildStatus } from "@statewalker/fragment.build/api";
import { L10n } from "@statewalker/system.l10n/api";
import { type Found, ID } from "./api.js";
import { projectOf } from "./projects.js";

/** The errors a message names; the agent finds the others. */
const NAMED = 5;
/** The longest of them, in characters. */
const LONGEST = 300;

const lineOf = (project: ProjectData, { uri, line, message }: Found) => {
  const at = uri ? `${pathIn(project.uri, uri) || uri}${line ? `:${line}` : ""}: ` : "";
  const text = message.replace(/\s+/g, " ").trim();
  return `- ${at}${text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text}`;
};

/** The message that asks to correct `errors`; with none, one to finish. */
export async function draftOf(ctx: Ctx, project: ProjectData, errors: Found[]): Promise<string> {
  const { name } = project;
  if (!errors.length)
    return ctx.t("fix.none", "In the project “{name}”, this does not work as I expect: ", { name });
  const said = await ctx.t("fix.errors", "Correct these errors in the project “{name}”:", { name });
  const more = errors.length - NAMED;
  return [
    said,
    ...errors.slice(0, NAMED).map((e) => lineOf(project, e)),
    ...(more > 0 ? [await ctx.t("fix.more", "and {more} more", { more })] : []),
  ].join("\n");
}

/** What to ask first: about what fails, about the project, or how to start. */
export async function suggest(scope: AgentContextScope): Promise<string[]> {
  const ctx = scope as Ctx;
  // the scope is the assistant's: its own `t` would look among the assistant's texts
  const t = await ctx.workspace.require(L10n).translator(ID);
  const project = await projectOf(ctx);
  if (!project)
    return [
      t("ask.start", "What can I make here, and how do I start?"),
      t("ask.example", "Make a small example notebook with a chart, and explain it"),
    ];
  const { name } = project;
  const { builds } = await ctx.runtime.run(BuildStatus, { project: project.uri });
  return [
    ...(builds.some((b) => b.state === "failed")
      ? [t("ask.fix", "Why does “{name}” not build? Correct it", { name })]
      : []),
    t("ask.explain", "Explain what the project “{name}” does and how it is built", {
      name,
    }),
    t("ask.next", "What is worth improving in “{name}”? Change nothing yet", { name }),
  ];
}
