// PROTOTYPE: typed tokens. A token is a string id with a type attached for the compiler only:
// `{ id: "system.files/content" }` at run time, `AdapterToken<FileContent>` for TypeScript. The id is the
// key everywhere (registry, RPC, URIs, the JSON API), so tokens survive bundles, isolates and the
// wire; the type parameter makes `handle.require(FileContent)` return a `FileContent` and makes a
// provider that returns something else a compile error.
//
// Sources: workspace.core's class keys (break across bundles and RPC), shared-adapters' string
// keys with a typed getter (`newAdapter<T>("model:x")`), the walkthrough's typed tokens
// (statewalker-root subjects/platform/research/porcelain-walkthrough.md). Kept: the string id of
// shared-adapters; the phantom type of the walkthrough.

import {
  type InputOf,
  type JsonSchema,
  jsonSchemaOf,
  type OutputOf,
  type Schema,
} from "./json-schema.js";
import { isId, splitKey } from "./keys.js";

/** Phantom fields: never set, only read by the compiler. */
declare const ADAPTER: unique symbol;
declare const COMMAND_ARGS: unique symbol;
declare const COMMAND_RESULT: unique symbol;
declare const COMMAND_ERRORS: unique symbol;
declare const CHANGE_PAYLOAD: unique symbol;
declare const VIEW_RESULT: unique symbol;

/** An adapter id with the type of the object its providers return. */
export interface AdapterToken<T> {
  readonly kind: "adapter";
  readonly id: string;
  readonly [ADAPTER]?: T;
}

/** A route a command answers at (statewalker/statewalker-root#834): `<prefix>/http/<fragment
 * id>/<path>`, `path` of `[a-z0-9.-]` segments and `:name` parameters ("notes/:name"). */
export interface HttpRoute {
  readonly method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly path: string;
}

/** No declared errors. */
// biome-ignore lint/complexity/noBannedTypes: the empty record of codes
export type NoErrors = {};

/** A command id with the types of its arguments, its reply (both JSON) and its declared errors'
 * data, by code: its contract (ADR fragment-declaration-api, point 6). Plain data. */
export interface CommandToken<A, R, E extends object = NoErrors> {
  readonly kind: "command";
  readonly id: string;
  /** What agents, `api.json` and the page call it (ADR point 1, the human's answer of
   * 2026-12-20): an MCP tool's title. The page's wording may differ (`command(…, { title })`). */
  readonly title?: string;
  /** What it does and when to use it, in English, for who chooses a command: an agent, a search
   * (`CommandLabels`). */
  readonly description?: string;
  /** What it is about, broadly, as people read it ("Files"). */
  readonly categories?: readonly string[];
  /** The groups of commands it belongs to, as dot hierarchies ("git.write.branches"). */
  readonly tags?: readonly string[];
  /** Other words it is looked for by ("trash", "directory"). */
  readonly keywords?: readonly string[];
  /** What running it needs (the authorizer's `class`, @statewalker/core.sdk/access): "write" when absent. */
  readonly access?: CommandAccess;
  /** Who may run it besides a person's page (ADR commands-exposures-and-agents): "agent",
   * "mcp", "http". */
  readonly expose?: readonly string[];
  /** Whether a page's text may name it (a `view` block, `ViewSlot.call`): only one that changes
   * nothing, whoever wrote the text. "at-once" runs as the page opens (it costs little too),
   * "once-asked" when the reader says so (a question to a model). Without it, a text can't. */
  readonly embed?: "at-once" | "once-asked";
  /** The argument that is the address of the file a text is in, where the text that names the command
   * leaves it out (a chat about its page). */
  readonly embedIn?: string;
  /** Its arguments' JSON Schema: an MCP tool's `inputSchema`, checked before `run`. */
  readonly input?: JsonSchema;
  /** Its result's JSON Schema: an MCP tool's `outputSchema`, an OpenAPI `200`. */
  readonly output?: JsonSchema;
  /** Its declared errors, by code: each one's `data` schema, its `description` the English
   * message (`{field}` the data's fields), translated as `error.<code>` (ADR point 10). */
  readonly errors?: { readonly [K in keyof E]: JsonSchema };
  /** The route it also answers at, its arguments the route's parameters, the query's and the
   * body's (a JSON object); declaring one exposes it to "http". */
  readonly http?: HttpRoute;
  readonly [COMMAND_ARGS]?: A;
  readonly [COMMAND_RESULT]?: R;
  readonly [COMMAND_ERRORS]?: E;
}

/** A view name ("editor", "html") with the type `open()` resolves to. */
export interface ViewToken<R> {
  readonly kind: "view";
  readonly id: string;
  readonly [VIEW_RESULT]?: R;
}

export type Token =
  | AdapterToken<unknown>
  | CommandToken<unknown, unknown, object>
  | ViewToken<unknown>;

export const adapterToken = <T>(id: string): AdapterToken<T> => ({ kind: "adapter", id });

export type CommandAccess = "read" | "write" | "admin";

/** What a command is found and grouped by, beside its title: optional, and in English. None of it
 * says who may run it (`access`, `expose`). */
export interface CommandLabels {
  /** What it does and when to use it, in a sentence or two. */
  description?: string;
  /** What it is about, broadly, as people read it: one of a few names ("Files", "Notes"). */
  categories?: readonly string[];
  /** The groups of commands it belongs to, as dot hierarchies: "git.write" is under "git" (ADR
   * tokens-for-external-agents, 3). Its subject (`git`), or one capability (`isCapability`).
   * `fragment.…` and `level.…` are reserved. */
  tags?: readonly string[];
  /** Other words it is looked for by ("trash", "directory"). */
  keywords?: readonly string[];
}

/** The labels of `of` alone: those it has. */
export const labelsOf = ({
  description,
  categories,
  tags,
  keywords,
}: CommandLabels): CommandLabels => ({
  ...(description ? { description } : {}),
  ...(categories?.length ? { categories } : {}),
  ...(tags?.length ? { tags } : {}),
  ...(keywords?.length ? { keywords } : {}),
});

/** Whether `tag` is one a command may declare. */
export const isTag = (tag: string): boolean =>
  /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/.test(tag) && !/^(fragment|level)(\.|$)/.test(tag);

/** What a capability lets its holder do with its subject. `read` changes nothing; `write` makes or
 * changes what it is about; `run` starts or stops work; `share` lets others outside the
 * application have something; `manage` sets it up: connections, rights, settings. */
export const CAPABILITY_ACTIONS = ["read", "write", "run", "share", "manage"] as const;
export type CapabilityAction = (typeof CAPABILITY_ACTIONS)[number];

/** Whether `tag` is a capability, `<subject>.<action>` with more detail or none ("git.read",
 * "git.write.branches"): the only tags by which an outside agent may be given commands. Every other
 * tag is for finding and placing, or tells the code something ("git", "agents.ask-first"), and
 * grants nothing. Tags of outside tools ("outside.<server>") are named by others: never one. */
export const isCapability = (tag: string): boolean => {
  const [subject, action] = tag.split(".");
  return (
    isTag(tag) &&
    subject !== "outside" &&
    (CAPABILITY_ACTIONS as readonly (string | undefined)[]).includes(action)
  );
};

/** The mark of a command whose arguments, or what it starts, may leave the application, though it is
 * no `share`: a page read from the web (its address says something), a script that may call out. An
 * agent that read restricted data asks its person before each (statewalker/statewalker-root#1355). */
export const SENDS_OUT = "agents.sends-out";

/** Whether a command with these tags may send what it is given out of the application: it has the
 * mark, it shares, or it is a tool of an outside server. */
export const sendsOut = (tags: readonly string[] = []): boolean =>
  tags.some((tag) => {
    const [subject, action] = tag.split(".");
    return tag === SENDS_OUT || subject === "outside" || (isCapability(tag) && action === "share");
  });

/** Whether `tag` is `group`, or under it. */
export const isUnderTag = (group: string, tag: string): boolean =>
  tag === group || tag.startsWith(`${group}.`);

/** Whether one of `tags` is one that is taken, or under it: how a menu's group or an application's
 * place takes a command (`MenuGroup.takes`, `ApplicationPlace.takes`). */
export const takesTag = (takes: readonly string[] = [], tags: readonly string[] = []): boolean =>
  takes.some((group) => tags.some((tag) => isUnderTag(group, tag)));

/** A command token's declaration (ADR fragment-declaration-api): each schema is plain JSON Schema
 * or a Standard JSON Schema object (Valibot's `toStandardJsonSchema`, zod 4, TypeBox, ArkType). */
export interface CommandDeclaration<
  I extends Schema | undefined,
  O extends Schema | undefined,
  E extends Readonly<Record<string, Schema>>,
> extends CommandLabels {
  title: string;
  access?: CommandAccess;
  expose?: readonly string[];
  embed?: "at-once" | "once-asked";
  embedIn?: string;
  http?: HttpRoute;
  input?: I;
  output?: O;
  errors?: E;
}

/** The arguments' type of a token whose input is `I`: inferred from a Standard schema; any object
 * for plain JSON Schema or none. */
export type ArgsFrom<I> = I extends { readonly "~standard": unknown }
  ? InputOf<I>
  : Record<string, unknown>;

/**
 * A command token: its contract (ADR fragment-declaration-api, point 6). Its schemas are
 * converted to plain JSON Schema 2020-12 here, once, each keeping its schema's own
 * `~standard.validate` for the runtime's checks; the token stays plain data. Its arguments' and result's types are inferred from `input` and `output`, its errors'
 * data from `errors`: no type parameters to keep in step. A refinement JSON Schema cannot say
 * throws.
 */
export function commandToken<
  I extends Schema | undefined = undefined,
  O extends Schema | undefined = undefined,
  E extends Readonly<Record<string, Schema>> = NoErrors,
>(
  id: string,
  declaration: CommandDeclaration<I, O, E>,
): CommandToken<ArgsFrom<I>, OutputOf<O>, { [K in keyof E]: OutputOf<E[K]> }>;
export function commandToken(
  id: string,
  o: {
    title?: string;
    access?: CommandAccess;
    expose?: readonly string[];
    embed?: "at-once" | "once-asked";
    embedIn?: string;
    http?: HttpRoute;
    input?: Schema;
    output?: Schema;
    errors?: Readonly<Record<string, Schema>>;
  } & CommandLabels = {},
): CommandToken<unknown, unknown, object> {
  const { input, output, errors, ...meta } = o;
  return {
    kind: "command",
    id,
    ...meta,
    ...(input ? { input: contractOf(input) } : {}),
    ...(output ? { output: contractOf(output, "output") } : {}),
    ...(errors
      ? {
          errors: Object.fromEntries(
            Object.entries(errors).map(([code, s]) => [code, contractOf(s, "output")]),
          ),
        }
      : {}),
  };
}

/** `schema`'s plain JSON Schema, carrying the schema's own `~standard` (not enumerable, so the
 * token stays plain JSON to `JSON.stringify` and to a clone): the runtime checks values with its
 * `~standard.validate`, except on an output side that differs from the input side, which is
 * checked as its JSON (amendment of 2026-12-21 "Standard Schema is the validation API",
 * statewalker/statewalker-root#1031). Plain JSON Schema stays as it is, checked as `s.json`. */
function contractOf(schema: Schema, io: "input" | "output" = "input"): JsonSchema {
  const json = jsonSchemaOf(schema, io);
  const standard = (schema as { "~standard"?: { validate?: unknown } })["~standard"];
  if (json === schema || typeof standard?.validate !== "function") return json;
  // a schema's `validate` checks its input side: where its output side says more (zod's
  // `z.object` is closed on output), a result or error data is checked as the published JSON,
  // so what agents see is what is checked (merge gate, #555 H1)
  if (io === "output" && JSON.stringify(json) !== JSON.stringify(jsonSchemaOf(schema, "input")))
    return json;
  Object.defineProperty(json, "~standard", { value: standard });
  return json;
}

export const viewToken = <R>(id: string): ViewToken<R> => ({ kind: "view", id });

/** What a view adapter is: something that opens, with string parameters from its URI. `context`
 * opens other views of the same resource (a chain: ast -> minified), cached and cycle-checked.
 * Only core.sdk calls it: everyone else opens `resource.view(name, params)`. */
export interface View<R> {
  open(params: Record<string, string>, context: ViewContext): Promise<R>;
}

/** What a view gets to open the views it is made from. */
export interface ViewContext {
  open<R>(view: ViewToken<R> | string, params?: Record<string, string>): Promise<R>;
}

export type AdapterOf<K> = K extends AdapterToken<infer T> ? T : never;
// biome-ignore lint/suspicious/noExplicitAny: any errors
export type ArgsOf<K> = K extends CommandToken<infer A, unknown, any> ? A : never;
// biome-ignore lint/suspicious/noExplicitAny: any errors
export type ResultOf<K> = K extends CommandToken<unknown, infer R, any> ? R : never;
/** A token's declared errors' data types, by code. */
export type ErrorsOf<K> = K extends CommandToken<unknown, unknown, infer E> ? E : never;

/** A typed change (ADR fragment-declaration-api, point 12; statewalker/statewalker-platform#497):
 * an adapter or a server part announces it, and the open views whose type declares it
 * (`viewType({ on })`) reload. A type only, no schema: its payload must be cloneable. */
export interface ChangeToken<T> {
  readonly kind: "change";
  readonly id: string;
  readonly [CHANGE_PAYLOAD]?: T;
}

export const changeToken = <T = Record<string, never>>(id: string): ChangeToken<T> => ({
  kind: "change",
  id,
});

/** What a content view (html, thumb, meta) opens to: a body and its MIME type. */
export interface Rendition {
  mime: string;
  body: unknown;
}

// ---- keys from the id written once (prototype P1, H1) -------------------------------------------

/** A view object a fragment opens by name (`Views.open`): its id and its type, `<id>/<local>`. */
export interface ViewObjectRef {
  readonly id: string;
  readonly type: string;
}

/** The token constructors of one fragment, bound to its id: every key is `<id>/<local key>`, the
 * id written once (`const { command, adapter, change } = declare(ID)`). The tokens equal those
 * spelled by hand (`commandToken(\`${ID}/greet\`, …)`): plain data, byte for byte. */
export interface Declare {
  readonly id: string;
  /** `<id>/<local>`; throws when `local` is not `[a-z0-9-]` parts. */
  key(local: string): string;
  command<
    I extends Schema | undefined = undefined,
    O extends Schema | undefined = undefined,
    E extends Readonly<Record<string, Schema>> = NoErrors,
  >(
    local: string,
    declaration: CommandDeclaration<I, O, E>,
  ): CommandToken<ArgsFrom<I>, OutputOf<O>, { [K in keyof E]: OutputOf<E[K]> }>;
  adapter<T>(local: string): AdapterToken<T>;
  change<T = Record<string, never>>(local: string): ChangeToken<T>;
  view<R>(local: string): ViewToken<R>;
  /** A view object of the fragment's: its object's id `local`, its type `<id>/<local>`. */
  viewObject(local: string): ViewObjectRef;
}

/** The token constructors of fragment `id` (`declare(ID)`). */
export function declare(id: string): Declare {
  if (!isId(id)) throw new Error(`declare: "${id}" is not a well-formed fragment id`);
  const key = (local: string) => {
    const full = `${id}/${local}`;
    if (splitKey(full)?.owner !== id)
      throw new Error(`declare(${id}): "${local}" is not a local key ([a-z0-9-] parts)`);
    return full;
  };
  return {
    id,
    key,
    command: (local, declaration) => commandToken(key(local), declaration),
    adapter: (local) => adapterToken(key(local)),
    change: (local) => changeToken(key(local)),
    view: (local) => viewToken(`${id}.${local}`),
    viewObject: (local) => ({ id: local, type: key(local) }),
  };
}
