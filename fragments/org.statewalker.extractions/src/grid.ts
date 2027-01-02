// What the grid of a definition shows and does (client/): the rows of a table by file, a column
// changed in the definition's file, where a value stands in its document, and the tables as a file to
// keep. Each acts as its caller, and none asks a model.

import { type Ctx, command, fail, isFail, toBase64 } from "@statewalker/core.sdk";
import { Products } from "@statewalker/fragment.build/api";
import { excelOf } from "@statewalker/fragment.office/excel";
import { holds } from "@statewalker/fragment.sites/checked";
import { EditFile, FileContent } from "@statewalker/system.files/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  ChangeColumn,
  type Definition,
  Export,
  Grid,
  type GridFile,
  Locate,
  MAX_SHOWN,
  type Table,
  type ValuePlace,
} from "./api.js";
import { changeColumn } from "./columns.js";
import { readDefinition } from "./extract.js";
import {
  definitionAt,
  folderOf,
  isAsked,
  nameOf,
  type Plan,
  placeOf,
  planOf,
  readFiles,
  rightsOf,
} from "./fill.js";
import { quotePattern } from "./found.js";
import { type Column, filesOf, type ReadFile, rowsOf, tableOf } from "./parquet.js";

async function read(
  ctx: Ctx,
  token: typeof Grid | typeof Export,
  uri: string,
): Promise<Definition> {
  const found = await definitionAt(ctx, uri);
  if (!found) return fail(token, "not-found", { definition: uri });
  if (found.problems)
    return fail(token, "not-a-definition", { definition: uri, problems: found.problems });
  return found.definition;
}

/** What is known of one file for the table `name`. */
function shownOf(plan: Plan, i: number, file: ReadFile, name: string, { each }: Table): GridFile {
  const { uri, path, text } = plan.documents[i] as Plan["documents"][number];
  const { state, problem, answers = [], kept } = file;
  const rows = rowsOf({ each, fields: [] }, kept.get(name) ?? []);
  const shown: GridFile = {
    uri,
    path,
    state: state as GridFile["state"],
    ...(problem ? { problem } : {}),
    ...(rows.length && file.text !== text?.key ? { old: true as const } : {}),
    rows,
    evidence: [],
    problems: [],
    open: {},
  };
  plan.units.forEach((unit, n) => {
    if (unit.table !== name) return;
    // one that is asked by itself tells of its column, also where it says nothing of it
    const own = each === undefined ? unit.asked.fields[0]?.name : undefined;
    const answer = answers[n];
    if (!answer) {
      if (!text || state === "other kind") return;
      const open = plan.found?.untested || isAsked(plan, text.key, unit) ? "waiting" : "not opened";
      for (const field of unit.asked.fields) shown.open[field.name] = open;
      return;
    }
    for (const { row, field, quote } of answer.evidence) shown.evidence.push({ row, field, quote });
    for (const { row, field = own, message } of answer.problems)
      shown.problems.push({
        ...(row === undefined ? {} : { row }),
        ...(field === undefined ? {} : { field }),
        message,
      });
  });
  return shown;
}

/** The changes of definitions, one after the other for each: two at once would stop one. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(uri: string, work: () => Promise<T>): Promise<T> {
  const next = (turns.get(uri) ?? Promise.resolve()).then(work, work);
  const over = () => {
    if (turns.get(uri) === next) turns.delete(uri);
  };
  turns.set(uri, next);
  next.then(over, over);
  return next;
}

/** A program for tables takes a text that begins so for a formula, and the texts are those of
 * documents. A number or a phone number is none. */
const FORMULA = /^[=@\t\r]|^[+-](?![\d\s().,/-]*$)/;
const cellOf = (value: unknown, type: Column["type"]) => {
  if (value === null || value === undefined) return "";
  const text = type === "json" ? JSON.stringify(value) : String(value);
  const plain = type === "text" && FORMULA.test(text) ? `'${text}` : text;
  return /[",\r\n]|^\s|\s$/.test(plain) ? `"${plain.replaceAll('"', '""')}"` : plain;
};
/** As programs for tables read it: with the mark that says it is UTF-8, its lines ended as theirs. */
const csvOf = (columns: readonly Column[]) =>
  new TextEncoder().encode(
    `\ufeff${[
      columns.map((c) => cellOf(c.name, "text")),
      ...(columns[0]?.data ?? []).map((_, i) => columns.map((c) => cellOf(c.data[i], c.type))),
    ]
      .map((cells) => `${cells.join(",")}\r\n`)
      .join("")}`,
  );

const TYPED = new Set(["integer", "decimal", "date"]);

export const gridCommands = () => [
  command(Grid, async (ctx, { definition: uri, table: wanted, from = 0 }) => {
    const definition = await read(ctx, Grid, uri);
    const name = wanted ?? (Object.keys(definition.tables)[0] as string);
    const table = Object.hasOwn(definition.tables, name) ? definition.tables[name] : undefined;
    if (!table) return fail(Grid, "no-table", { table: name });
    const plan = await planOf(ctx, uri, definition);
    const page = { ...plan, documents: plan.documents.slice(from, from + MAX_SHOWN) };
    const files = await readFiles(ctx, page, uri);
    return {
      tables: definition.tables,
      table: name,
      files: files.map((file, i) => shownOf(page, i, file, name, table)),
      count: plan.documents.length,
      chosen: definition.files,
      write: rightsOf(ctx).writes(uri),
      unreachable: plan.unreachable,
    };
  }),

  command(ChangeColumn, async (ctx, { definition: uri, confirm, ...change }) => {
    const { table, column, put, at } = change;
    if (put === undefined && at === undefined && column !== undefined && confirm !== false) {
      const yes = await confirmed(ctx, {
        title: await ctx.t("remove.title", "Remove the Column “{column}”?", { column }),
        message: await ctx.t(
          "remove.message",
          "It leaves the definition, and the tables the next time they are filled. Until then its answers are kept: the same column added again has them back.",
        ),
        yes: await ctx.t("remove.ok", "Remove"),
      });
      if (!yes) return { cancelled: true as const };
    }
    const once = async () => {
      const found = await definitionAt(ctx, uri);
      if (!found) return fail(ChangeColumn, "not-found", { definition: uri });
      if (found.problems)
        return fail(ChangeColumn, "not-a-definition", {
          definition: uri,
          problems: found.problems,
        });
      const text = (await ctx.workspace.resource(uri).require(FileContent).text()) ?? "";
      const changed = changeColumn(text, change);
      if (changed.missing === "table") return fail(ChangeColumn, "no-table", { table });
      if (changed.missing) return fail(ChangeColumn, "no-column", { table, field: column ?? "" });
      const { problems } = readDefinition(changed.text);
      if (problems)
        return fail(ChangeColumn, "no-change", {
          reason: [...new Set(problems.map((p) => p.message))].join("; "),
        });
      // as an edit of the text that was read: an agent or an editor may write the file meanwhile
      if (changed.text !== text)
        await ctx.command(EditFile)({ uri, edits: [{ old: text, new: changed.text }] });
      return {};
    };
    return inTurn(uri, async () => {
      for (let tries = 1; ; tries++)
        try {
          return await once();
        } catch (e) {
          const meanwhile =
            isFail(e, EditFile, "not-there") || isFail(e, EditFile, "changed-meanwhile");
          if (!meanwhile || tries === 5) throw e;
        }
    });
  }),

  command(Locate, async (ctx, { uri, quote }) => {
    rightsOf(ctx).assert(uri, "read");
    const { project, path } = placeOf(ctx.workspace, uri);
    const sections =
      (await ctx.workspace.requireFor(Products, undefined).sections(project, path)) ?? [];
    const section = sections.find((s) => holds(s.markdown, quote));
    if (!section) return {};
    const place: ValuePlace = { ...section.place, section: section.key };
    const pattern = quotePattern(quote);
    return { place: pattern ? { ...place, found: { ...pattern, near: quote } } : place };
  }),

  command(Export, async (ctx, { definition: uri, as, table }) => {
    const definition = await read(ctx, Export, uri);
    const { tables } = definition;
    const one = table ?? (Object.keys(tables)[0] as string);
    if (!Object.hasOwn(tables, one)) return fail(Export, "no-table", { table: one });
    const plan = await planOf(ctx, uri, definition);
    // without their rows the file would look whole
    if (plan.unreachable.length)
      return fail(Export, "out-of-reach", { projects: plan.unreachable.join(", ") });
    const files = await readFiles(ctx, plan, uri);
    const name = nameOf(folderOf(uri));
    if (as === "csv")
      return {
        name: `${name}-${one}.csv`,
        base64: toBase64(csvOf(tableOf(one, tables[one] as Table, files))),
      };
    const sheets = [
      ...Object.entries(tables).map(([t, of]) => [t, tableOf(t, of, files)] as const),
      ["_files", filesOf(files)] as const,
    ].map(([title, columns]) => ({
      name: title,
      columns: columns.map((c) => ({ name: c.name, typed: TYPED.has(c.type) })),
      rows: (columns[0]?.data ?? []).map((_, i) =>
        columns.map(({ data, type }) => {
          const value = data[i];
          if (value === null || value === undefined) return "";
          return type === "json" ? JSON.stringify(value) : String(value);
        }),
      ),
    }));
    return { name: `${name}.xlsx`, base64: toBase64(excelOf(sheets)) };
  }),
];
