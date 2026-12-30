// The comparison of folders in the page: its view, a member's own, one per set of folders; what
// opens it, from the menu of the folders chosen in the explorer too. The view's data names the
// folders, never their files: the page asks for them as its member (`CompareFolders`), and again
// when `rev` changes, which a change in any of the folders makes.

import {
  type Ctx,
  childUri,
  command,
  fail,
  nameOf,
  provide,
  shownPath,
  typedUri,
  Views,
  viewType,
  type Workspace,
  within,
} from "@statewalker/core.sdk";
import { type FileAction, FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  CompareFolders,
  CompareWith,
  FOLDERS,
  FOLDERS_TYPE,
  type Folders,
  ID,
  ShowFolders,
} from "./api.js";
import { compareFolders, folderOf } from "./folders.js";
import { FOLDER_LABELS, TEXTS } from "./labels.js";
import { userOf } from "./views.js";

interface Params {
  user?: string;
  /** The folders compared, sorted: which one is the base may change in the view. */
  folders: string[];
}

const viewId = ({ user = "", folders }: Params) =>
  `compare-folders-${[user, ...folders].map(encodeURIComponent).join("~")}`;

const trimmed = (uri: string) => uri.replace(/\/+$/, "");

/** The folders as a comparison takes them: a base that is the right one is none. */
function rolesOf({ left, right, base }: Folders): Required<Folders> {
  const of = { left: trimmed(left), right: trimmed(right), base: trimmed(base ?? "") };
  return { ...of, base: of.base === of.right ? "" : of.base };
}

/** The folders at `uris` when the caller sees each of them as one. */
async function areFolders(scope: Parameters<typeof folderOf>[0], uris: readonly string[]) {
  const found = await Promise.all(uris.map((uri) => folderOf(scope, uri)));
  return uris.find((_, i) => !found[i]);
}

async function show(ctx: Ctx, folders: Folders, page?: string) {
  const roles = rolesOf(folders);
  const uris = [...new Set(Object.values(roles).filter(Boolean))].sort();
  const missing = await areFolders(ctx, uris);
  if (missing) return fail(ShowFolders, "not-a-folder", { uri: missing });
  const user = userOf(ctx);
  const params: Params = { ...(user ? { user } : {}), folders: uris };
  const views = ctx.get(Views);
  const surfaceId = await views.open({
    id: viewId(params),
    type: FOLDERS_TYPE,
    params: params as never,
  });
  await views.update(surfaceId, { ...roles });
  ctx.get(Workbench).focusOutput({ surfaceId }, { user, page });
  return { surfaceId };
}

type Say = (key: keyof typeof TEXTS, vars?: Record<string, string>) => Promise<string> | string;

/** The menu of folders chosen in the explorer: two or three are compared, one asks for the others. */
const folderActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace: Workspace) => ({
      async offer(uris, asked) {
        const [first, second, third] = uris;
        if (!first || uris.length > 3) return [];
        if (await areFolders({ workspace, ...asked }, uris)) return [];
        const t = await workspace.require(L10n).translator(ID);
        const say = (key: keyof typeof TEXTS) => t(key, TEXTS[key]);
        const action = (title: string, command: string, args: Record<string, unknown>) =>
          [{ title, icon: "columns-2", command, args }] satisfies FileAction[];
        if (!second) return action(say("action.with"), CompareWith.id, { uri: first });
        if (!third)
          return action(say("action.two"), ShowFolders.id, { left: first, right: second });
        // (which one is the base is a choice of the view)
        return action(say("action.three"), ShowFolders.id, {
          base: first,
          left: second,
          right: third,
        });
      },
    }),
  });

/** The folder a path is typed for: beside `uri` when it has no slash. */
const typedFolder = (text: string, uri: string) => {
  const typed = text.trim();
  if (!typed || typed.includes("/")) return typedUri(typed);
  const above = trimmed(uri).split("/").slice(0, -1).join("/");
  return above.length > "resource://".length ? childUri(above, typed) : typedUri(typed);
};

async function compareWith(ctx: Ctx, uri: string) {
  if (await areFolders(ctx, [uri])) return fail(CompareWith, "not-a-folder", { uri });
  const say: Say = (key, vars) => ctx.t(key, TEXTS[key], vars);
  const user = userOf(ctx);
  let problem: string | undefined;
  let values: Record<string, string | boolean> = {};
  for (;;) {
    const answer = await ctx.get(Workbench).ask({
      ...(user && { answeredBy: user }),
      title: await say("with.title", { folder: shownPath(uri) }),
      message: await say("with.message"),
      ...(problem && { problem }),
      inputs: [
        {
          name: "other",
          label: await say("with.other"),
          value: String(values.other ?? ""),
          placeholder: shownPath(uri),
          required: true,
        },
        {
          name: "base",
          label: await say("with.base"),
          value: String(values.base ?? ""),
          help: await say("with.base.help"),
        },
      ],
      choices: [
        { id: "ok", label: await say("with.do"), variant: "primary" },
        { id: "cancel", label: await say("cancel") },
      ],
    });
    if (answer.choice !== "ok") return { cancelled: true as const };
    values = answer.values;
    const right = typedFolder(String(values.other ?? ""), uri);
    const base = typedFolder(String(values.base ?? ""), uri);
    const uris = [right, base].filter(Boolean);
    const missing = right ? await areFolders(ctx, uris) : "";
    if (missing === undefined) return show(ctx, { left: uri, right, ...(base && { base }) });
    problem = await say("with.missing", { folder: missing && shownPath(missing) });
  }
}

export const folderViews = () => [
  viewType({
    type: FOLDERS_TYPE,
    title: "Compare Folders",
    icon: "columns-2",
    place: { zone: "main" },
    fields: ["left", "right", "base"],
    data: ["title", "folders", "rev", "labels"],
    async load(object, ctx) {
      const { folders } = object.params as unknown as Params;
      const labels = Object.fromEntries(
        await Promise.all(
          Object.entries(FOLDER_LABELS).map(async ([key, english]) => [
            key,
            // (`{names}` are the page's to fill)
            await ctx.t(key, english, { count: "{count}", done: "{done}", total: "{total}" }),
          ]),
        ),
      );
      const shown = [object.fields.left, object.fields.right].map(String);
      const names = (shown[0] ? shown : folders).filter(Boolean).map(nameOf);
      object.data.title = `${labels["folders.title"]}: ${names.join(" ↔ ")}`;
      object.data.folders = folders;
      object.data.labels = labels;
      object.data.rev = Number(object.data.rev ?? 0) + 1;
    },
    watches: (object, uri) =>
      (object.params as unknown as Params).folders.some(
        (folder) => within(uri, folder) || within(folder, uri),
      ),
    components: () => [{ id: "root", component: FOLDERS }],
    // it changes what its member's own view shows, no file
    readerActions: ["roles"],
    actions: {
      /** Another folder is the left one, the right one or the base. */
      roles: async ({ object, input }) => {
        const { folders } = object.params as unknown as Params;
        const given = (input ?? {}) as Partial<Folders>;
        const roles = rolesOf({
          left: String(given.left ?? ""),
          right: String(given.right ?? ""),
          base: String(given.base ?? ""),
        });
        if (![roles.left, roles.right].every((uri) => folders.includes(uri))) return;
        if (roles.base && !folders.includes(roles.base)) return;
        Object.assign(object.fields, roles);
      },
    },
  }),
  command(CompareFolders, compareFolders),
  command(ShowFolders, (ctx, { page, ...folders }) => show(ctx, folders, page)),
  command(CompareWith, (ctx, { uri }) => compareWith(ctx, trimmed(uri))),
  folderActions(),
];
