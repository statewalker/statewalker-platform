// The definition of an extraction: read from its file and checked, each error with its place; and a
// JSON Schema taken as fields.

import { type JsonSchema, type Problem, validate } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { pathOf } from "@statewalker/fragment.collections/collection";
import { MAX_PATTERN, refusedPattern } from "@statewalker/fragment.search/patterns";
import { type Definition, FIELD_TYPES, type Field, SAVES, type Table, type Tables } from "./api.js";

/** The most fields of a definition, all tables together: each has its room in one answer. */
export const MAX_FIELDS = 100;
/** The digits of a decimal, all of them and those after the point when the field does not say. */
export const PRECISION = 18;
/** What `find` takes when it does not say: on 510 contracts, a phrase for each of 14 clauses opened 56%
 * of them at this closeness and found 79% of those with the clause. And enough files to say, when none has
 * anything, that fewer than 5% of the others do. */
export const NEAR = 0.4;
export const SAMPLE = 60;

export const DIGITS = 2;

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
const text = (description: string, maxLength = 2000) =>
  s.string({ minLength: 1, maxLength, description });

const FIELD = s.strict({
  name: text("The column: letters without accents, digits and _, a letter first", 63),
  type: s.enum(FIELD_TYPES),
  description: s.optional(text("What is expected, told to the model")),
  options: s.optional(
    s.array(text("One of the options", 200), {
      minItems: 1,
      maxItems: 200,
      uniqueItems: true,
      description: "What a choice chooses from",
    }),
  ),
  example: s.optional(text("A value as it should look", 200)),
  required: s.optional(s.boolean({ description: "A row without it is reported" })),
  unit: s.optional(text("What a number counts", 60)),
  minimum: s.optional(s.number()),
  maximum: s.optional(s.number()),
  digits: s.optional(
    s.integer({
      minimum: 0,
      maximum: PRECISION - 1,
      description: "Of a decimal: how many digits stand after the point",
    }),
  ),
  list: s.optional(s.boolean({ description: "Any number of values instead of one" })),
});

/** What a definition's file holds. */
export const DEFINITION = s.strict({
  title: s.optional(text("What it is called", 200)),
  files: s.array(text("<project>/<path>, with * and **; ! first leaves out", 500), {
    minItems: 1,
    maxItems: 100,
    description: "The documents to read",
  }),
  about: s.optional(text("Told to the model once, for all fields", 4000)),
  update: s.optional(
    s.enum(["auto"], {
      description:
        "auto: the tables are filled again by themselves as files change, once an administrator allows it",
    }),
  ),
  save: s.optional(
    s.enum(SAVES, {
      description:
        "What the files of the tables are: parquet keeps the types, csv and jsonl read well in git",
    }),
  ),
  to: s.optional(
    text("A SQL database that is a data source of the project: it gets the rows too", 64),
  ),
  larger: s.optional(
    s.boolean({
      description:
        "Whether the owner's strong model confirms each yes, and is asked where the checks fail",
    }),
  ),
  only: s.optional(
    text(
      "What a file has to be, read from its first page: of one that is something else nothing is asked",
      500,
    ),
  ),
  find: s.optional(
    s.strict(
      {
        fields: s.optional(
          s.array(text("<table>, <table>.<field>, or a field's name", 130), {
            minItems: 1,
            maxItems: MAX_FIELDS,
            description: "What it is for; everything when absent",
          }),
        ),
        patterns: s.optional(
          s.array(text("A regular expression with no groups, capitals or not", MAX_PATTERN), {
            minItems: 1,
            maxItems: 50,
          }),
        ),
        like: s.optional(
          s.array(text("What a passage would say", 500), { minItems: 1, maxItems: 20 }),
        ),
        near: s.optional(
          s.number({
            minimum: 0.2,
            maximum: 0.95,
            description: `How close in meaning a passage has to be to one of \`like\`, 1 for the same (${NEAR})`,
          }),
        ),
        sample: s.optional(
          s.integer({
            minimum: 0,
            maximum: 1000,
            description: `How many of the files it leaves out are read all the same, to tell what is missed (${SAMPLE})`,
          }),
        ),
      },
      { description: "Searches that choose the files to read: for rare things in many files" },
    ),
  ),
  tables: s.record(
    s.strict({
      each: s.optional(text("What one row is; without it, a document gives one row")),
      fields: s.array(FIELD, { minItems: 1, maxItems: MAX_FIELDS }),
    }),
    { description: "By name: the tables to fill" },
  ),
});

const NUMBERS = new Set(["integer", "decimal"]);

/** What is wrong with tables whose shape is right; `at` is the pointer to them. */
export function tablesProblems(tables: Tables, at = "/tables"): Problem[] {
  const found: Problem[] = [];
  const names = Object.entries(tables);
  const say = (where: string, message: string) => found.push({ at: `${at}${where}`, message });
  if (!names.length) say("", "needs a table");
  const same = new Set<string>();
  // SQL tells no small letters from capital ones
  const name = (value: string, where: string, known: Set<string>) => {
    if (!NAME.test(value))
      say(where, `"${value}" is no name: letters without accents, digits and _, a letter first`);
    else if (known.has(value.toLowerCase())) say(where, `"${value}" is there twice`);
    known.add(value.toLowerCase());
  };
  let count = 0;
  for (const [table, { fields }] of names) {
    name(table, `/${pointer(table)}`, same);
    const own = new Set<string>();
    fields.forEach((f, i) => {
      count++;
      const where = `/${pointer(table)}/fields/${i}`;
      const only = (key: keyof Field, ok: boolean, of: string) => {
        if (f[key] !== undefined && !ok) say(`${where}/${key}`, `is only for ${of}`);
      };
      name(f.name, `${where}/name`, own);
      if (f.type === "choice" && !f.options) say(where, "a choice needs its options");
      only("options", f.type === "choice", "a choice");
      for (const key of ["minimum", "maximum", "unit"] as const)
        only(key, NUMBERS.has(f.type), "an integer or a decimal");
      only("digits", f.type === "decimal", "a decimal");
      if (f.list && f.type === "boolean") say(`${where}/list`, "a yes or no can't be a list");
      if (f.minimum !== undefined && f.maximum !== undefined && f.minimum > f.maximum)
        say(`${where}/minimum`, "is above the maximum");
    });
  }
  if (count > MAX_FIELDS) say("", `has ${count} fields, and ${MAX_FIELDS} are the most`);
  return found;
}

const pointer = (key: string) => key.replaceAll("~", "~0").replaceAll("/", "~1");

/** The fields that `find` is for, as `<table>.<field>`, or a table alone where its rows are asked whole;
 * and those of its names that are none. */
export function soughtIn({ tables, find }: Pick<Definition, "tables" | "find">) {
  const all = Object.entries(tables).flatMap(([table, { each, fields }]) =>
    each === undefined
      ? fields.map(({ name }) => ({
          of: `${table}.${name}`,
          names: [table, `${table}.${name}`, name],
        }))
      : [{ of: table, names: [table] }],
  );
  const wanted = find?.fields;
  return {
    sought: new Set(
      find
        ? all.flatMap((a) => (!wanted || a.names.some((n) => wanted.includes(n)) ? [a.of] : []))
        : [],
    ),
    unknown: (wanted ?? []).flatMap((name, i) =>
      all.some((a) => a.names.includes(name)) ? [] : [i],
    ),
  };
}

const REFUSED = {
  long: "is too long",
  escape: "has \\\\p or \\\\k, which are not taken",
  invalid: "is no regular expression",
  group: "has a group: write its choices as patterns of their own",
  repeats: "has more than one *, + or {…}, or more than three ?: make it simpler, or several",
};

function findProblems(given: Definition): Problem[] {
  const { find } = given;
  if (!find) return [];
  return [
    ...(find.patterns || find.like ? [] : [{ at: "/find", message: "needs patterns or like" }]),
    ...(find.near !== undefined && !find.like
      ? [{ at: "/find/near", message: "is only for like" }]
      : []),
    ...soughtIn(given).unknown.map((i) => ({
      at: `/find/fields/${i}`,
      message:
        "is no table, and no field of a table of one row; a table with each is named as a whole",
    })),
    ...(find.patterns ?? []).flatMap((pattern, i) => {
      const why = refusedPattern(pattern);
      return why ? [{ at: `/find/patterns/${i}`, message: REFUSED[why] }] : [];
    }),
  ];
}

const KINDS: Record<string, string> = {
  object: "a group in { }",
  array: "a list in [ ]",
  string: "a text in quotes",
  number: "a number",
  integer: "a whole number",
  boolean: "true or false",
  null: "null",
};
const kindOf = (type = "") => KINDS[type] ?? type;
const WORDS: [RegExp, (...found: string[]) => string][] = [
  [/^Instance does not have required property "(.*)"\.$/, (_, key) => `"${key}" is missing`],
  [
    /^Instance type "(.*)" is invalid\. Expected "(.*)"\.$/,
    (_, is, wanted) => `is ${kindOf(is)}, and has to be ${kindOf(wanted)}`,
  ],
  [
    /^Instance does not match any of \[(.*)\]\.$/,
    (_, all = "") => `has to be one of ${all.replaceAll(",", ", ")}`,
  ],
  [/^Not expected\.$/, () => "is not known here: look for a typing mistake"],
  [/^Array has too few items .*$/, () => "is empty"],
  [/^String is too short .*$/, () => "is empty"],
  [
    /^Array has too many items \((\d+) > (\d+)\)\.$/,
    (_, n, most) => `has ${n}, and ${most} are the most`,
  ],
  [
    /^String is too long \((\d+) > (\d+)\)\.$/,
    (_, n, most) => `has ${n} letters, and ${most} are the most`,
  ],
];
/** What the schema's checker says, in the words of whoever wrote the file. */
function inWords(message: string): string {
  for (const [form, say] of WORDS) {
    const found = form.exec(message);
    if (found) return say(...found);
  }
  return message;
}

/** A problem of a definition in a line for a person. Its place is told by names: a field and a table by
 * its own, a file by its path, others by their number from 1. */
export function lineOf({ at, message }: Problem, given?: unknown): string {
  const steps = at.split("/").filter(Boolean);
  let node = given;
  const names = steps.map((step) => {
    const key = step.replaceAll("~1", "/").replaceAll("~0", "~");
    const list = Array.isArray(node);
    node = (node as Record<string, unknown> | undefined)?.[key];
    if (!list) return key;
    const name = typeof node === "string" ? node : (node as { name?: unknown } | undefined)?.name;
    return typeof name === "string" && name ? `"${name}"` : String(Number(key) + 1);
  });
  if (names.length) return `${names.join(" › ")}: ${message}`;
  return message.startsWith("is ") ? `The file ${message}` : message;
}

/** What a definition's file says, or what is wrong with it: where (a JSON Pointer) and what. */
export function readDefinition(
  text: string,
): { definition: Definition; problems?: undefined } | { problems: Problem[]; given?: unknown } {
  if (!text.trim())
    return {
      problems: [{ at: "/", message: "is empty: Help, Tables from files, has an example to copy" }],
    };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { problems: [{ at: "/", message: `is no JSON: ${(e as Error).message}` }] };
  }
  const shape = validate(DEFINITION, value);
  if (shape.length)
    return {
      problems: shape.map(({ at, message }) => ({ at, message: inWords(message) })),
      given: value,
    };
  const given = value as Definition;
  const files = given.files.map(pathOf);
  const problems = [
    ...files.flatMap((file, i) =>
      file === undefined
        ? [{ at: `/files/${i}`, message: "is no path of a project: <project>/<path>" }]
        : [],
    ),
    ...tablesProblems(given.tables),
    ...findProblems(given),
  ];
  return problems.length
    ? { problems, given: value }
    : { definition: { ...given, files: files as string[] } };
}

// ---- a JSON Schema as fields --------------------------------------------------------------------

/** The type of the column that holds a field, in SQL. */
export function columnOf(field: Field): string {
  if (field.list) return "JSON";
  if (field.type === "decimal") return `DECIMAL(${PRECISION}, ${field.digits ?? DIGITS})`;
  return COLUMNS[field.type];
}
const COLUMNS = {
  text: "VARCHAR",
  choice: "VARCHAR",
  integer: "BIGINT",
  boolean: "BOOLEAN",
  date: "DATE",
  datetime: "TIMESTAMP",
};

/** How deep objects may stand in each other in a schema taken as fields. */
const DEEP = 8;

/**
 * A JSON Schema as tables. Its object is one row of the table `name`; a list of objects is a table of
 * its own, with a row for each. An object in an object gives its fields with its name in front
 * (`address_city`). What no field can say is told with its place in the schema.
 */
export function tablesOf(
  schema: JsonSchema,
  name = "rows",
): { tables: Tables; problems?: undefined } | { problems: Problem[] } {
  const tables: Tables = {};
  const problems: Problem[] = [];
  const say = (at: string, message: string) => {
    problems.push({ at: at || "/", message });
  };

  /** What stands behind a `$ref`, an `allOf` of one, and "this or null"; `null` is no type here,
   * because every field may be empty. */
  const plainOf = (given: JsonSchema, at: string): JsonSchema | undefined => {
    let node = given;
    for (let i = 0; i < DEEP; i++) {
      const { $ref, anyOf, oneOf, allOf, ...rest } = node as JsonSchema & Record<string, unknown>;
      const several = (anyOf ?? oneOf ?? allOf) as JsonSchema[] | undefined;
      if (typeof $ref === "string") {
        const target = resolved(schema, $ref);
        if (!target) return void say(at, `${$ref} is not in the schema`);
        node = { ...target, ...rest };
      } else if (Array.isArray(several)) {
        const real = several.filter((x) => x?.type !== "null");
        if (real.length !== 1) return void say(at, "may be several things: a field has one type");
        node = { ...(real[0] as JsonSchema), ...rest };
      } else {
        if (!Array.isArray(node.type)) return node;
        const types = node.type.filter((t) => t !== "null");
        if (types.length !== 1) return void say(at, "may be several things: a field has one type");
        node = { ...node, type: types[0] as "string" };
      }
    }
    return void say(at, "refers to itself");
  };

  const column = (words: readonly string[]) =>
    words
      .join("_")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^[_0-9]+|_+$/g, "");

  const described = (node: JsonSchema) =>
    [node.description, node.title].find((x): x is string => typeof x === "string" && !!x.trim());

  const fieldOf = (node: JsonSchema, name: string, required: boolean, at: string) => {
    const field = scalar(node, at, say);
    if (!field) return;
    const description = described(node);
    const example = (node.examples as unknown[] | undefined)?.[0] ?? node.example;
    return {
      name,
      ...field,
      ...(description ? { description } : {}),
      ...(typeof example === "string" || typeof example === "number"
        ? { example: String(example) }
        : {}),
      ...(required ? { required } : {}),
    } satisfies Field;
  };

  const table = (name: string, given: Table) => {
    if (!given.fields.length) return;
    if (Object.hasOwn(tables, name)) say("", `would give two tables named "${name}"`);
    else tables[name] = given;
  };

  /** The fields of an object; its lists of objects become tables where `inner` allows. */
  const fieldsOf = (node: JsonSchema, at: string, path: string[], inner: boolean): Field[] => {
    if (path.length > DEEP) {
      say(at, "refers to itself");
      return [];
    }
    return Object.entries(node.properties ?? {}).flatMap(([key, value]): Field[] => {
      const where = `${at}/properties/${pointer(key)}`;
      const own = plainOf(value, where);
      if (!own) return [];
      const words = [...path, key];
      const named = column(words);
      const required = !path.length && !!node.required?.includes(key);
      if (own.type === "object" || (!own.type && own.properties))
        return fieldsOf(own, where, words, inner);
      if (own.type === "array") {
        const items = own.items && plainOf(own.items, `${where}/items`);
        if (!items) {
          if (!own.items) say(where, "does not say what it lists");
          return [];
        }
        if (items.type === "object" || (!items.type && items.properties)) {
          if (!inner) {
            say(where, "is a list in a list: a table has no tables in it");
            return [];
          }
          table(named, {
            each: described(own) ?? described(items) ?? `one of "${key}"`,
            fields: fieldsOf(items, `${where}/items`, [], false),
          });
          return [];
        }
        const field = fieldOf(
          { ...items, description: described(own) ?? described(items) ?? key },
          named,
          required,
          `${where}/items`,
        );
        return field ? [{ ...field, list: true }] : [];
      }
      const field = fieldOf(own, named, required, where);
      return field ? [field] : [];
    });
  };

  const top = plainOf(schema, "");
  if (top?.type === "array") {
    const items = top.items && plainOf(top.items, "/items");
    if (items?.properties)
      table(name, {
        each: described(top) ?? described(items) ?? "one thing of this kind",
        fields: fieldsOf(items, "/items", [], false),
      });
    else if (!problems.length) say("/items", "needs properties: they become the fields");
  } else if (top?.properties) table(name, { fields: fieldsOf(top, "", [], true) });
  else if (top) say("", "needs properties: they become the fields");
  if (problems.length) return { problems };
  // in the words of fields: two properties may give one name
  const wrong = tablesProblems(tables, "");
  return wrong.length ? { problems: wrong } : { tables };
}

function resolved(schema: JsonSchema, ref: string): JsonSchema | undefined {
  if (!ref.startsWith("#")) return undefined;
  let node: unknown = schema;
  for (const key of ref.slice(1).split("/").slice(1)) {
    const own = decodeURIComponent(key).replaceAll("~1", "/").replaceAll("~0", "~");
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, own)) return undefined;
    node = (node as Record<string, unknown>)[own];
  }
  return node as JsonSchema;
}

/** The type of a field, and what limits it, from a schema of one value. */
function scalar(
  node: JsonSchema,
  at: string,
  say: (at: string, message: string) => void,
): Omit<Field, "name"> | undefined {
  const limits = Object.fromEntries(
    (["minimum", "maximum"] as const).flatMap((k) =>
      typeof node[k] === "number" ? [[k, node[k]]] : [],
    ),
  );
  if (node.enum) {
    const options = node.enum.filter((x) => x !== null);
    if (options.length && options.every((x) => typeof x === "string"))
      return { type: "choice", options };
    say(at, "has options that are not texts");
    return undefined;
  }
  switch (node.type) {
    case "string":
      if (node.format === "date") return { type: "date" };
      return { type: node.format === "date-time" ? "datetime" : "text" };
    case "integer":
      return { type: "integer", ...limits };
    case "number": {
      const step = typeof node.multipleOf === "number" ? String(node.multipleOf) : "";
      const digits = /^\d*\.(\d+)$/.exec(step)?.[1]?.length;
      return { type: "decimal", ...limits, ...(digits ? { digits } : {}) };
    }
    case "boolean":
      return { type: "boolean" };
    default:
      say(at, node.type ? `"${node.type}" is no type of a field` : "does not say its type");
      return undefined;
  }
}
