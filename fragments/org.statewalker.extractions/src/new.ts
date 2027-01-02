// "New Table from Files…": a person names some files and what they want to know of each, and gets a
// definition to fill its tables with. The model describes the columns where one answers; without it,
// each thing they named is a column of text, which they can change.

import { Access, type Ctx, command, provide } from "@statewalker/core.sdk";
import { pathOf } from "@statewalker/fragment.collections/collection";
import {
  type FileAction,
  FileActions,
  OpenResource,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { type Definition, type Field, ID, New, SUFFIX, Suggest } from "./api.js";

/** Words as a name that a query needs no quotes for. */
const plainName = (words: string) =>
  words
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[_0-9]+|_+$/g, "")
    .slice(0, 40);

/** What a person names, a comma or a line between two, as the columns of a table. */
export function columnsOf(wish: string): Field[] {
  const names = new Set<string>();
  return wish
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((part, i): Field => {
      const own = plainName(part);
      let name = own || `column_${i + 1}`;
      for (let n = 2; names.has(name); n++) name = `${own || "column"}_${n}`;
      names.add(name);
      return { name, type: "text", description: part.slice(0, 2000) };
    });
}

/** The folder that the definition of a table from `path` (`<project>/…`) goes into: that of a file, the
 * one around a folder, the last with no mask in its name. */
function folderIn(path: string): string {
  const parts = path.split("/").filter(Boolean);
  const mask = parts.findIndex((part) => /[*?]/.test(part));
  const plain = mask < 0 ? parts : parts.slice(0, mask);
  const last = plain.at(-1) ?? "";
  // a file stands in its folder; a folder's tables go beside it
  const file = mask < 0 && /\.[^./]+$/.test(last);
  return (file || mask < 0 ? plain.slice(0, -1) : plain).join("/") || (plain[0] ?? "");
}

const uriOf = (path: string) => `resource://${path.split("/").map(encodeURIComponent).join("/")}`;

/** Where the definition goes: beside the files, under a name that nothing has, neither a folder nor a
 * definition. It may be a name that the definition chooses: its own folder is never read. */
async function placeFor(ctx: Ctx, files: string[], name: string): Promise<string> {
  const folder = folderIn(files.find((file) => !file.startsWith("!")) ?? "");
  for (let i = 1; ; i++) {
    const own = `${folder}/${name}${i > 1 ? ` ${i}` : ""}`;
    const taken = async (path: string) =>
      (await ctx.command(StatFile)({ uri: uriOf(path) })).exists;
    if (!(await taken(own)) && !(await taken(`${own}${SUFFIX}`))) return uriOf(`${own}${SUFFIX}`);
  }
}

export const making = () => [
  command(
    New,
    async (ctx, { files: given = [] }) => {
      const user = ctx.caller ? (ctx.runtime.principal().user ?? "") : "";
      const paths = given.map((uri) => pathOf(uri) ?? "").filter(Boolean);
      const shared = sharedName(paths);
      let values: Record<string, string | boolean> = {
        files: paths.join("\n"),
        wish: "",
        name: shared
          ? await ctx.t("new.own-of", "{name} table", { name: shared })
          : await ctx.t("new.own", "new table"),
      };
      let problem: string | undefined;
      for (;;) {
        const answer = await ctx.get(Workbench).ask({
          ...(user && { answeredBy: user }),
          title: await ctx.t("new.title", "New Table from Files"),
          message: await ctx.t(
            "new.message",
            "A model finds the same things in each file and writes them into a table, a column for each. First it only looks at a few files to describe the columns: you see what the filling takes before it begins.",
          ),
          ...(problem && { problem }),
          inputs: [
            {
              name: "files",
              label: await ctx.t("new.files", "Files and folders, one on each line"),
              type: "multiline",
              value: String(values.files),
              required: true,
              help: await ctx.t(
                "new.files.help",
                "The project's name comes first: notes/offers, or notes/offers/*.pdf",
              ),
            },
            {
              name: "wish",
              label: await ctx.t("new.wish", "What to find in each, with commas between"),
              value: String(values.wish),
              required: true,
              help: await ctx.t("new.wish.help", "who made the offer, total price, date"),
            },
            {
              name: "name",
              label: await ctx.t("new.name", "Name"),
              value: String(values.name),
              required: true,
            },
          ],
          choices: [
            { id: "ok", label: await ctx.t("new.do", "Make It"), variant: "primary" },
            { id: "cancel", label: await ctx.t("ask.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "ok") return { cancelled: true as const };
        values = { ...values, ...answer.values };
        const wish = String(values.wish).trim();
        const name = String(values.name)
          .replace(/[/\\]+/g, " ")
          .trim();
        const lines = String(values.files)
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        const files = lines.map(pathOf);
        const wrong = lines.find((_, i) => !files[i]);
        const fields = columnsOf(wish);
        if (wrong !== undefined || !lines.length || !fields.length || !name) {
          problem =
            wrong === undefined
              ? await ctx.t("new.missing", "Name the files, what to find, and the table.")
              : await ctx.t("new.wrong", "“{file}” is no path: begin with the project's name.", {
                  file: wrong,
                });
          continue;
        }
        const named = files as string[];
        const suggested = await ctx.command(Suggest).settle({ files: named, wish });
        if ("error" in suggested && suggested.error.code === "nothing") {
          problem = suggested.error.message;
          continue;
        }
        const definition: Definition =
          "value" in suggested
            ? { ...suggested.value.definition, title: name }
            : { title: name, files: named, tables: { [tableOf(name)]: { fields } } };
        const uri = await placeFor(ctx, named, name);
        try {
          await ctx.command(WriteFile)({ uri, text: `${JSON.stringify(definition, null, 2)}\n` });
        } catch (e) {
          problem = e instanceof Error ? e.message : String(e);
          continue;
        }
        await ctx.command(OpenResource).settle({ uri });
        return { definition: uri };
      }
    },
    { menu: { menu: "file", group: "new", order: 7, icon: "table" } },
  ),
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        const level = workspace.require(Access).who?.({ caller })?.level;
        if (!uris.length || uris.some((uri) => uri.endsWith(SUFFIX))) return [];
        if (caller && level === "read") return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action.new", "New Table from These…"),
            icon: "table",
            group: "project",
            command: New.id,
            args: { files: [...uris] },
          },
        ] satisfies FileAction[];
      },
    }),
  }),
];

/** The name of a table, from that of its definition; "rows" where no Latin letter is in it. */
export const tableOf = (name: string) => plainName(name) || "rows";

/** What the files have in common, to name their table by: the one file or folder, or the folder that
 * all of them are in. Nothing where they are from several, or a whole project. */
export function sharedName(paths: readonly string[]): string {
  const [first = "", ...others] = paths;
  const inOne = (path: string) => path.split("/").slice(0, -1).join("/");
  const shared = !others.length
    ? first
    : others.every((path) => inOne(path) === inOne(first))
      ? inOne(first)
      : "";
  const parts = shared.split("/").filter(Boolean);
  return parts.length > 1 ? (parts.at(-1) as string).replace(/\.[^.]+$/, "") : "";
}
