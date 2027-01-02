// A script's `ai` (statewalker/statewalker-root#1201), done by the runtime half: a text, data of a
// schema, or an answer from the project's documents, by the owner's model. The key, the address and
// the model's name stay on this side. Whether the project may ask, and how much, is its instance's
// (ai-limits.ts); that its manifest asks for it is seen here.

import {
  Access,
  type Ctx,
  childUri,
  type ProjectManifest,
  Projects,
  uriPath,
} from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import { ListDocuments, SUFFIX } from "@statewalker/fragment.collections/api";
import { Answers } from "@statewalker/fragment.wiki/api";
import {
  MAX_ANSWER_TOKENS,
  Model,
  type ModelApi,
  type ModelStep,
  type ModelStepOptions,
} from "@statewalker/system.agents/api";
import { askData } from "@statewalker/system.agents/data";
import { StatFile } from "@statewalker/system.files/api";
import {
  type AiAnswer,
  type AiExtractOptions,
  type AiField,
  type AiOptions,
  type AiRows,
  ID,
  MAX_PROMPT,
  MAX_SCHEMA,
  RowsFromFiles,
} from "./api.js";
import { namesOf } from "./grant.js";
import type { AiAsk, Answered } from "./harness.js";
import { withAllOpen } from "./platform.js";

/** Whether a manifest asks for the model: `"scripts": { "ai": true }`. */
export const asksAi = (manifest: ProjectManifest | undefined): boolean =>
  (manifest?.scripts as { ai?: unknown } | undefined)?.ai === true;

/** Where a script's questions may look beside its project: its data sources that are folders. */
export type Folders = Record<string, string>;

/** `uri` is `folder` or in it. */
const isIn = (uri: string, folder: string) => uri === folder || uri.startsWith(`${folder}/`);

function textOf(what: string, value: unknown, most: number): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${what} is a text, not empty`);
  if (value.length > most)
    throw new Error(`${what} is too long: ${value.length} characters, at most ${most}`);
  return value;
}

/** The options, checked: they come from a script. */
function optionsOf(given: unknown): { system?: string } & ModelStepOptions {
  const { system, use, maxTokens } = (given ?? {}) as Partial<Record<keyof AiOptions, unknown>>;
  if (use !== undefined && use !== "fast" && use !== "strong")
    throw new Error('The model to use is "fast" or "strong"');
  if (
    maxTokens !== undefined &&
    !(
      Number.isInteger(maxTokens) &&
      Number(maxTokens) > 0 &&
      Number(maxTokens) <= MAX_ANSWER_TOKENS
    )
  )
    throw new Error(`maxTokens is a whole number from 1 to ${MAX_ANSWER_TOKENS}`);
  return {
    ...(system !== undefined && { system: textOf("The instructions", system, MAX_PROMPT) }),
    ...(use && { use }),
    ...(maxTokens !== undefined && { maxTokens: Number(maxTokens) }),
    for: ID,
  };
}

const messagesOf = (prompt: unknown, system: string | undefined): ModelStep["messages"] => [
  ...(system ? [{ role: "system" as const, text: system }] : []),
  { role: "user", text: textOf("What the model is asked", prompt, MAX_PROMPT) },
];

/** The keywords a schema may have, and which of them hold schemas. No others: the answer is checked
 * in the runtime, where a pattern, or a schema that refers to itself, could take for ever. */
const PLAIN = new Set([
  ...["type", "title", "description", "enum", "const", "required", "default", "examples"],
  ...["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"],
  ...["minLength", "maxLength", "minItems", "maxItems"],
]);

function checkSchema(schema: unknown): void {
  if (typeof schema === "boolean") return;
  if (typeof schema !== "object" || !schema || Array.isArray(schema))
    throw new Error("The schema has a part that is no schema");
  for (const [key, value] of Object.entries(schema)) {
    if (PLAIN.has(key)) continue;
    if (key === "items" || key === "additionalProperties") checkSchema(value);
    else if (key === "properties" && value && typeof value === "object")
      Object.values(value).forEach(checkSchema);
    else if (key === "anyOf" && Array.isArray(value)) value.forEach(checkSchema);
    else
      throw new Error(
        `The schema has "${key}", which is not taken here: check that in the script instead`,
      );
  }
}

function schemaOf(given: unknown) {
  const text = JSON.stringify(given) ?? "";
  if (text.length > MAX_SCHEMA)
    throw new Error(`The schema is too long: ${text.length} characters, at most ${MAX_SCHEMA}`);
  const schema = JSON.parse(text || "null");
  if (schema?.type !== "object")
    throw new Error('The schema is a JSON Schema of an object: { type: "object", properties: … }');
  checkSchema(schema);
  return schema;
}

/** The documents that `about` names, with where to look for them: a folder or a file of the project
 * or of a source that is a folder, or a collection there. What some members of the project don't see
 * is left out: whoever reads the project reads what its scripts answer. */
async function documentsOf(ctx: Ctx, project: string, about: unknown, sources: Folders) {
  const { source, path = "" } = (typeof about === "string" ? { path: about } : (about ?? {})) as {
    source?: unknown;
    path?: unknown;
  };
  const root =
    source === undefined
      ? project
      : Object.hasOwn(sources, String(source))
        ? (sources[String(source)] as string)
        : undefined;
  if (!root) throw new Error(`"${source}" is no data source of this project that is a folder`);
  const names = namesOf(path);
  const uri = names.length ? childUri(root, names.join("/")) : root;
  const access = ctx.workspace.require(Access);
  const folders = Object.values(sources);
  const shown = (its: string) =>
    folders.some((folder) => isIn(its, folder)) ||
    (isIn(its, project) && !access.hides?.(its, project));
  const none = () => new Error(`"${path}" is not there, or is hidden from some members`);
  if (!shown(uri) || !(await ctx.runtime.run(StatFile, { uri })).exists) throw none();
  if (!uri.endsWith(SUFFIX))
    return { folders: [uri], taken: (its: string) => isIn(its, uri) && shown(its) };
  if (!ctx.workspace.registry.command(ListDocuments.id))
    throw new Error("This application has no collections");
  const { collection, documents, partial } = await ctx.runtime.run(ListDocuments, {
    collection: uri,
  });
  const places = collection.files
    .filter((file) => !file.startsWith("!"))
    .map((file) => {
      const parts = file.split("/").filter(Boolean);
      const mask = parts.findIndex((name) => /[*?]/.test(name));
      const place = `resource://${uriPath((mask < 0 ? parts : parts.slice(0, mask)).join("/"))}`;
      if (![project, ...folders].some((folder) => isIn(place, folder)))
        throw new Error(
          `"${path}" names "${file}", which is not in this project: an administrator connects its folder as a data source`,
        );
      return place;
    });
  return {
    // a search of a folder with nothing of it would find nothing
    folders: [...new Set(places)].filter(
      (place) => partial || documents.some((d) => isIn(d.uri, place)),
    ),
    taken: (its: string) => chosen(collection.files, plainOf(its)) && shown(its),
  };
}

/** `/<project>/<path>` of a URI, as a collection's paths are compared. */
const plainOf = (uri: string) => `/${decodeURIComponent(uri.slice("resource://".length))}`;

/** What the model answers to `question` from the documents, its citations as numbers. */
async function answerFrom(
  ctx: Ctx,
  project: string,
  [about, question]: [about: unknown, question: unknown],
  sources: Folders,
  model: ModelApi["step"],
): Promise<AiAnswer> {
  const { registry } = ctx.workspace;
  if (!registry.has(Answers.id))
    throw new Error("This application can't answer from documents: it has no wiki");
  const asked = textOf("The question", question, MAX_PROMPT);
  const from = await documentsOf(ctx, project, about, sources);
  const answer = from.folders.length
    ? await ctx.workspace.requireFor(Answers, undefined).from(asked, { ...from, model })
    : undefined;
  if (!answer) return { text: "", sources: [] };
  const { citations } = answer;
  return {
    text: citations.reduce((t, { cite }, i) => t.replaceAll(cite, `[${i + 1}]`), answer.text),
    sources: citations.map(({ uri, title, snippet, ...its }) => {
      const [name, folder] = Object.entries(sources).find(([, at]) => isIn(uri, at)) ?? [];
      const inside = isIn(uri, project);
      const path = decodeURIComponent(uri.slice((inside ? project : (folder ?? "")).length + 1));
      const { startLine, endLine, page, sheet, startRow, endRow, slide, time } = its;
      const place = { startLine, endLine, page, sheet, startRow, endRow, slide, time };
      return {
        ...(!inside && name && { source: name }),
        path,
        title,
        snippet,
        ...Object.fromEntries(Object.entries(place).filter(([, v]) => v !== undefined)),
      };
    }),
  };
}

/** The typed rows of the documents that `files` names, or how many are left to read. */
async function rowsFrom(
  ctx: Ctx,
  project: string,
  [files, fields, options, going]: readonly unknown[],
  sources: Folders,
  model: ModelApi["step"],
  left: number,
): Promise<AiRows<Record<string, unknown>> | { more: number }> {
  const { registry } = ctx.workspace;
  if (!registry.has(RowsFromFiles.id))
    throw new Error("This application can't extract rows from documents");
  const { source, path = "**" } = (
    typeof files === "object" && files && !Array.isArray(files) ? files : { path: files }
  ) as { source?: unknown; path?: unknown };
  const connected = typeof source === "string" && Object.hasOwn(sources, source);
  if (source !== undefined && !connected)
    throw new Error(`"${source}" is no data source of this project that is a folder`);
  const root = connected ? (sources[source] as string) : project;
  const masks = (Array.isArray(path) ? path : [path]).map((mask) => {
    const without = typeof mask === "string" && mask.startsWith("!");
    // no name that begins with a dot, and none that leads out
    const names = namesOf(without ? (mask as string).slice(1) : mask);
    return `${without ? "!" : ""}${[plainOf(root).slice(1), ...names].join("/")}`;
  });
  if (!masks.some((mask) => !mask.startsWith("!"))) throw new Error("Name the files to read");
  const access = ctx.workspace.require(Access);
  const got = await ctx.workspace.requireFor(RowsFromFiles, undefined).from(
    {
      project,
      files: masks,
      fields: fields as AiField[],
      options: (options ?? {}) as AiExtractOptions,
      going: going === true,
    },
    {
      taken: (uri) => isIn(uri, root) && (connected || !access.hides?.(uri, project)),
      model,
      left,
    },
  );
  if ("more" in got) return got;
  const fileOf = (uri: string) => decodeURIComponent(uri.slice(root.length + 1));
  return {
    rows: got.rows.map(({ uri, row }) => ({ ...row, _file: fileOf(uri) })),
    problems: got.problems.map(({ uri, ...its }) => ({ file: fileOf(uri), ...its })),
    leftOut: got.leftOut,
  };
}

/** Does what a script of the project at `uri` asks of the model, and tells the tokens it took, also
 * where there is no answer. */
export async function think(
  ctx: Ctx,
  uri: string,
  ask: AiAsk,
  sources: Folders,
  left: number,
  agent?: string,
): Promise<Answered & { used: number }> {
  let used = 0;
  try {
    // all but these two read documents
    if (ask[0] !== "text" && ask[0] !== "data") withAllOpen(agent, `"ai.${ask[0]}"`);
    const manifest = (await ctx.workspace.requireFor(Projects, undefined).of(uri))?.manifest;
    if (!asksAi(manifest))
      throw new Error(
        'The project does not ask for the model: its manifest says "scripts": { "ai": true }',
      );
    const model = ctx.workspace.registry.has(Model.id)
      ? ctx.workspace.requireFor(Model, undefined)
      : undefined;
    if (!model || !(await model.ready()))
      throw new Error("No model is set up here: the owner chooses one in the settings");
    const step: ModelApi["step"] = async (its, options) => {
      const answer = await model.step(its, { ...options, for: ID });
      const { input = 0, output = 0 } = answer.used ?? {};
      // a provider that doesn't tell: about four letters a token
      used += input + output || Math.ceil(JSON.stringify([its, answer]).length / 4);
      return answer;
    };
    const [what, ...rest] = ask;
    if (what === "ask")
      return {
        value: await answerFrom(ctx, uri, rest as [unknown, unknown], sources, step),
        used,
      };
    if (what === "extract")
      return { value: await rowsFrom(ctx, uri, rest, sources, step, left), used };
    if (what === "data") {
      const [prompt, schema, given] = rest;
      const { system, ...options } = optionsOf(given);
      const messages = messagesOf(prompt, system);
      const asked = { name: "answer", messages, schema: schemaOf(schema) };
      return { value: await askData({ step }, asked, options), used };
    }
    if (what !== "text") throw new Error(`The model has no "${what}"`);
    const { system, ...options } = optionsOf(rest[1]);
    const answer = await step({ messages: messagesOf(rest[0], system) }, options);
    if (answer.cut)
      throw new Error("The model's answer was too long and was cut off: raise maxTokens");
    return { value: answer.text ?? "", used };
  } catch (e) {
    return { refused: String((e as Error)?.message ?? e), used };
  }
}
