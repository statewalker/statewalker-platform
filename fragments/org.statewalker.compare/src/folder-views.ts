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

/** The two folders as a comparison reads best: a folder that only shows what others hold, such as a
 * version of a project, is the older one, so what came since is new. */
function inOrder(workspace: Workspace, left: string, right: string) {
  const shows = (uri: string) => !!workspace.resource(uri).mount.shows;
  return shows(left) && !shows(right) ? { left: right, right: left } : { left, right };
}

/** How many folders are offered to compare one with. */
const MOST = 50;

/** The folders `uri` may be compared with, the likeliest first: what it is a version of, the same
 * folder in the other storages, those beside it, and the storages. Only those the caller sees. */
async function likely(ctx: Ctx, uri: string): Promise<{ value: string; label: string }[]> {
  const { workspace } = ctx;
  const { mount, path } = workspace.resource(uri);
  const inside = path.replace(/^\/+|\/+$/g, "");
  const at = (root: string, path: string) => (path ? `${root}/${path}` : root);
  const relative = uri.slice(mount.root.length).replace(/^\/+/, "");
  const others = workspace.mounts().filter((other) => other !== mount);
  const found = [
    ...(mount.shows?.folders ?? []).map((folder) => at(trimmed(folder), relative)),
    ...(relative ? others.map((other) => at(other.root, relative)) : []),
  ];
  const above = inside.split("/").slice(0, -1).join("/");
  const parent = trimmed(at(mount.root, relative.split("/").slice(0, -1).join("/")));
  if (inside)
    for await (const { kind, name } of (await folderOf(ctx, parent))?.list("/") ?? [])
      if (kind === "directory" && !name.startsWith(".")) found.push(childUri(parent, name));
  found.push(...others.map((other) => other.root));
  if (above) found.push(parent);
  const uris = [...new Set(found)].filter((other) => other !== uri).slice(0, MOST);
  const seen = await Promise.all(uris.map((other) => folderOf(ctx, other).catch(() => undefined)));
  return uris.flatMap((value, i) => (seen[i] ? [{ value, label: said(workspace, value) }] : []));
}

/** A folder as the explorer shows it: its storage by its title. */
function said(workspace: Workspace, uri: string): string {
  const { mount } = workspace.resource(uri);
  return `${mount.title}${shownPath(uri).slice(shownPath(mount.root).length)}`;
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
          [{ title, icon: "columns-2", group: "open", command, args }] satisfies FileAction[];
        if (!second) return action(say("action.with"), CompareWith.id, { uri: first });
        if (!third)
          return action(say("action.two"), ShowFolders.id, inOrder(workspace, first, second));
        // (which one is the base is a choice of the view)
        return action(say("action.three"), ShowFolders.id, {
          base: first,
          left: second,
          right: third,
        });
      },
    }),
  });

/** The folder a path is typed for: beside `uri` when it has no slash. A storage may be named as the
 * explorer shows it ("Browser Storage/documents"). */
const typedFolder = (workspace: Workspace, text: string, uri: string) => {
  const typed = text.trim();
  const [first = "", ...rest] = typed.split("/").filter(Boolean);
  const named = workspace.mounts().filter((mount) => mount.title === first);
  const known = workspace.mounts().some((mount) => mount.mountPoint.split("/")[0] === first);
  if (typed.includes("/") && named.length === 1 && !known)
    return [
      (named[0] as { root: string }).root,
      ...rest.map((name) => name.replace(/[%?#]/g, encodeURIComponent)),
    ].join("/");
  if (!typed || typed.includes("/")) return typedUri(typed);
  const above = trimmed(uri).split("/").slice(0, -1).join("/");
  return above.length > "resource://".length ? childUri(above, typed) : typedUri(typed);
};

async function compareWith(ctx: Ctx, uri: string) {
  if (await areFolders(ctx, [uri])) return fail(CompareWith, "not-a-folder", { uri });
  const say: Say = (key, vars) => ctx.t(key, TEXTS[key], vars);
  const user = userOf(ctx);
  const { workspace } = ctx;
  const options = await likely(ctx, uri);
  let problem: string | undefined;
  let values: Record<string, string | boolean> = {};
  for (;;) {
    const answer = await ctx.get(Workbench).ask({
      ...(user && { answeredBy: user }),
      title: await say("with.title", { folder: said(workspace, uri) }),
      message: await say("with.message"),
      ...(problem && { problem }),
      inputs: [
        ...(options.length
          ? [
              {
                name: "listed",
                label: await say("with.other"),
                type: "select" as const,
                value: String(values.listed ?? options[0]?.value),
                options,
              },
            ]
          : []),
        {
          name: "other",
          label: await say(options.length ? "with.typed" : "with.other"),
          value: String(values.other ?? ""),
          placeholder: shownPath(options[0]?.value ?? uri),
          ...(options.length ? {} : { required: true }),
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
    // a path typed wins over the list
    const right =
      typedFolder(workspace, String(values.other ?? ""), uri) || String(values.listed ?? "");
    const base = typedFolder(workspace, String(values.base ?? ""), uri);
    const uris = [right, base].filter(Boolean);
    const missing = right ? await areFolders(ctx, uris) : "";
    if (missing === undefined)
      return show(ctx, base ? { left: uri, right, base } : inOrder(workspace, uri, right));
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
