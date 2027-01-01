// The commands of the collections. Each reads and writes as its caller, through the files
// fragment's commands: who may not read a collection's file has no such collection, and a document
// they may not read is not named to them.

import {
  Access,
  type Ctx,
  childUri,
  command,
  fail,
  isFail,
  parentUri,
  Views,
} from "@statewalker/core.sdk";
import { chosen } from "@statewalker/core.sdk/access";
import { Delete, NewFolder, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { projectPaths } from "@statewalker/system.files/project-paths";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  ChangeCollection,
  COLLECTIONS_TYPE,
  type Collection,
  collectionsView,
  FOLDER,
  GetCollection,
  ListCollections,
  ListDocuments,
  MAX_FILES,
  MakeCollection,
  OwnFolder,
  RemoveCollection,
  RestoreCollection,
  ShowCollections,
  SUFFIX,
} from "./api.js";
import { fileName, type Held, parsed, pathOf, written } from "./collection.js";
import { documentsOf, findsNothing, withStates } from "./documents.js";

/** The collection whose file is `uri`; "not-found" or "not-a-collection" when it is none. */
async function readOne(
  ctx: Ctx,
  uri: string,
): Promise<Collection | "not-found" | "not-a-collection"> {
  let text: string | undefined;
  try {
    // none there, or none that they may read
    if (!(await ctx.runtime.run(StatFile, { uri })).exists) return "not-found";
    ({ text } = await ctx.runtime.run(ReadFile, { uri }));
  } catch (e) {
    if (isFail(e, StatFile, "bad-uri")) return "not-found";
    if (isFail(e, ReadFile, "not-a-file")) return "not-a-collection";
    throw e;
  }
  const held = uri.endsWith(SUFFIX) ? parsed(text ?? "") : undefined;
  return held ? { uri, ...held } : "not-a-collection";
}

const theOne = async (
  ctx: Ctx,
  token:
    | typeof GetCollection
    | typeof ListDocuments
    | typeof ChangeCollection
    | typeof OwnFolder
    | typeof RemoveCollection,
  collection: string,
): Promise<Collection> => {
  const one = await readOne(ctx, collection);
  return typeof one === "string" ? fail(token, one, { collection }) : one;
};

/** The paths as they are kept, each once; `refuse` one that names no project. */
const paths = (files: string[], refuse: (file: string) => never) => [
  ...new Set(files.map((file) => pathOf(file) ?? refuse(file))),
];

const write = (ctx: Ctx, uri: string, held: Held) =>
  ctx.runtime.run(WriteFile, { uri, text: written(held) });

/** The address of what `path` names, up to its first mask. */
function addressOf(path: string): string {
  const parts = path.replace(/^!/, "").split("/");
  const mask = parts.findIndex((part) => /[*?]/.test(part));
  const [root = "", ...rest] = mask < 0 ? parts : parts.slice(0, mask);
  return childUri(`resource://${root}`, rest.join("/"));
}

export const commands = () => [
  command(MakeCollection, async (ctx, { title, files, folder }) => {
    const notMade = (file: string) => fail(MakeCollection, "not-a-path", { file });
    const held = { title: title.trim(), files: paths(files, notMade) };
    const first = held.files.find((file) => !file.startsWith("!"));
    if (!folder && !first && files.length) return notMade(files[0] ?? "");
    let into = folder?.replace(/\/+$/, "");
    if (!into && !first) {
      const may = ctx.get(Access).of({ caller: ctx.caller });
      const roots = ctx.workspace.storages().map((project) => childUri(project.root, FOLDER));
      into = roots.find((uri) => ["write", "admin"].includes(may(uri))) ?? notMade("");
    }
    if (!into) {
      const at = addressOf(first as string);
      try {
        const { mount } = ctx.workspace.resource(at);
        into = childUri(ctx.workspace.projectOf(at)?.root ?? mount.root, FOLDER);
      } catch {
        return notMade(first as string);
      }
    }
    const uri = childUri(into, fileName(held.title));
    if ((await ctx.runtime.run(StatFile, { uri })).exists)
      return fail(MakeCollection, "exists", { uri });
    // with nothing named, what will be added to it
    if (!files.length) held.files = [pathOf(uri.slice(0, -SUFFIX.length)) as string];
    await write(ctx, uri, held);
    return { uri, ...held };
  }),

  command(ListCollections, async (ctx) => {
    const projects = await projectPaths(ctx);
    const files = projects.flatMap(({ uri, paths }) =>
      paths.filter((path) => path.endsWith(SUFFIX)).map((path) => childUri(uri, path)),
    );
    const all = await Promise.all(files.map((uri) => readOne(ctx, uri).catch(() => "not-found")));
    return {
      collections: all
        .filter((one): one is Collection => typeof one !== "string")
        .sort((a, b) => a.title.localeCompare(b.title) || a.uri.localeCompare(b.uri)),
    };
  }),

  command(GetCollection, (ctx, { collection }) => theOne(ctx, GetCollection, collection)),

  command(ListDocuments, async (ctx, { collection: uri }) => {
    const collection = await theOne(ctx, ListDocuments, uri);
    const { found, partial } = await documentsOf(ctx, collection.files);
    return {
      collection,
      documents: await withStates(ctx, found),
      partial,
      // (with more documents than are listed, one of these may be among the others)
      nothing: partial ? [] : await findsNothing(ctx, collection.files, found),
    };
  }),

  command(ChangeCollection, async (ctx, { collection: uri, title, add = [], remove = [] }) => {
    const { uri: _, ...now } = await theOne(ctx, ChangeCollection, uri);
    const refuse = (file: string) => fail(ChangeCollection, "not-a-path", { file });
    const gone = new Set(paths(remove, refuse));
    const files = [...new Set([...now.files.filter((f) => !gone.has(f)), ...paths(add, refuse)])];
    if (files.length > MAX_FILES) return fail(ChangeCollection, "too-many", { most: MAX_FILES });
    const next = { title: title?.trim() ?? now.title, files };
    await write(ctx, uri, next);
    return { uri, ...next };
  }),

  command(RemoveCollection, async (ctx, { collection, confirm = true }) => {
    const { title } = await theOne(ctx, RemoveCollection, collection);
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("remove.title", "Delete the collection “{title}”?", { title }),
        message: await ctx.t("remove.message", "Its documents stay where they are."),
        undo: true,
        yes: await ctx.t("remove.yes", "Delete Collection"),
      }))
    )
      return { cancelled: true as const };
    const { text = "" } = await ctx.runtime.run(ReadFile, { uri: collection });
    await ctx.runtime.run(Delete, { uri: collection, confirm: false, notice: false });
    await offerUndo(
      ctx,
      await ctx.t("removed", "Collection deleted: {title}", { title }),
      RestoreCollection,
      { collection, text },
    );
    return { collection };
  }),
  command(RestoreCollection, async (ctx, { collection: uri, text }) => {
    const held = uri.endsWith(SUFFIX) ? parsed(text) : undefined;
    if (!held) return fail(RestoreCollection, "not-a-collection", { collection: uri });
    if ((await ctx.runtime.run(StatFile, { uri })).exists)
      return fail(RestoreCollection, "exists", { uri });
    await ctx.runtime.run(WriteFile, { uri, text });
    return { uri, ...held };
  }),

  command(OwnFolder, async (ctx, { collection: uri }) => {
    const { uri: _, ...now } = await theOne(ctx, OwnFolder, uri);
    const folder = uri.slice(0, -SUFFIX.length);
    const path = pathOf(folder) as string;
    // what is taken already: the folder itself, not some of its files alone
    const taken = chosen(now.files, `/${path}`);
    if (!taken && now.files.length >= MAX_FILES)
      return fail(OwnFolder, "too-many", { most: MAX_FILES });
    // what the collection leaves out stays out, whatever is added: nothing may go there unseen
    const files = taken ? now.files : [...new Set([...now.files, path])];
    if (![path, `${path}/a`].every((at) => chosen(files, `/${at}`)))
      return fail(OwnFolder, "left-out", { folder: path });
    if (!(await ctx.runtime.run(StatFile, { uri: folder })).exists)
      await ctx.runtime.run(NewFolder, {
        uri: parentUri(folder),
        name: path.split("/").at(-1) as string,
      });
    if (!taken) await write(ctx, uri, { ...now, files });
    return { folder };
  }),

  command(
    ShowCollections,
    async (ctx) => {
      const user = ctx.caller ? (ctx.runtime.principal().user ?? "") : "";
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: collectionsView(user), type: COLLECTIONS_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", order: 2, icon: "library" } },
  ),
];
