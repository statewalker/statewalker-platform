// What is deleted goes to the trash of its storage (statewalker-platform#902): a hidden folder at the
// storage's root, `/.statewalker-trash/<id>/`, which holds the entry in `file/` and, in `info.json`,
// where it was, when it went and who deleted it. A move within the storage is all that a delete is
// then, and it comes back in the same way. After `KEEP_DAYS` it goes for good.
//
// The folder is hidden from every caller by a default rule of this fragment (index.ts), as the rules
// of a path no longer name a file that moved. So it is reached through these commands alone, which
// work as the runtime and check the caller's rules at the place where the entry was: who may not see
// that place is not told of it, and who may not write there neither restores nor erases it.
// A `.gitignore` in it keeps it out of a git repository that the storage is.

import {
  Access,
  type Ctx,
  childUri,
  command,
  isStorageError,
  type Mount,
  nameOf,
  parentUri,
  shownPath,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { act, bind, column, list, text } from "@statewalker/core.sdk/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import { type FilesApi, tryReadText, writeText } from "@statewalker/webrun-files";
import { Storage } from "./adapters.js";
import {
  EmptyTrash,
  ListTrash,
  ProjectFiles,
  RestoreFromTrash,
  ShowTrash,
  TRASH_TYPE,
  TrashChanged,
  type Trashed,
} from "./api.js";
import { Refusal, refusing } from "./failures.js";
import { ask, assertRemovable, freeName, kindOf, type Located, listed, locate } from "./ops.js";
import { inTrash, TRASH_ROOT as ROOT } from "./trash-paths.js";

const DAY = 24 * 60 * 60_000;
/** How long what was deleted can come back. */
export const KEEP_DAYS = 30;
const KEEP = KEEP_DAYS * DAY;
/** A member's own view of the trash. */
export const trashView = (user: string) => `trash-${user ? encodeURIComponent(user) : "-"}`;
/** The rows a view shows, the newest. */
const SHOWN = 100;

/** What `info.json` says. */
interface Info {
  /** Where it was in the storage ("/docs/a.md"). */
  path: string;
  kind: "file" | "directory";
  at: number;
  by?: string;
  size: number;
}

/** An entry in a storage's trash. */
interface Kept extends Info {
  id: string;
  mount: Mount;
  files: FilesApi;
  /** Where it was. */
  uri: string;
}

/** An entry's id says when it went: what is too old is known without reading each. */
const newId = (at: number) => `${at.toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
const timeOf = (id: string) =>
  /^[0-9a-z]+-[0-9a-f]{8}$/.test(id) ? Number.parseInt(id, 36) : undefined;
/** How a command names an entry: no address, since every address in the trash is hidden. */
const refOf = ({ id, mount }: Pick<Kept, "id" | "mount">) => `${id}@${mount.name}`;

const contentOf = ({ id, path }: Pick<Kept, "id" | "path">) =>
  `${ROOT}/${id}/file/${path.slice(path.lastIndexOf("/") + 1)}`;

const rawOf = (mount: Mount) => mount.require(ProjectFiles).files;

/** The address of a path of the storage, its names as they are. */
const uriIn = (mount: Mount, path: string) =>
  path
    .split("/")
    .filter(Boolean)
    .reduce((folder, name) => childUri(folder, name), mount.root);

/** How much a folder holds; what can't be read counts for nothing. */
async function sizeIn(files: FilesApi, path: string): Promise<number> {
  let size = 0;
  try {
    for await (const e of files.list(path, { recursive: true }))
      size += e.kind === "file" ? (e.size ?? 0) : 0;
  } catch (e) {
    console.error(`${path} could not be measured:`, e);
  }
  return size;
}

/** Whether the folder `path` has nothing in it, as far as its disk lets us look: a folder closed to us
 * lists as empty, and says so when it is read with what it holds. */
async function nothingIn(files: FilesApi, path: string): Promise<boolean> {
  for await (const _ of files.list(path)) return false;
  try {
    for await (const _ of files.list(path, { recursive: true })) return false;
    return true;
  } catch (e) {
    return /\b(EACCES|EPERM)\b/.test(String(e));
  }
}

const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

/** Moves an entry to its storage's trash; its name there, "" for an empty folder that could only be
 * removed. Undefined when there is none, or the storage did not move it. */
export async function toTrash(ctx: Ctx, from: Located): Promise<string | undefined> {
  const kind = await kindOf(from);
  if (!kind) return undefined;
  await assertRemovable(from);
  const { mount } = from.resource;
  const files = rawOf(mount);
  const at = Date.now();
  const id = newId(at);
  const by = userOf(ctx);
  const stats = await files.stats(from.path);
  const size = stats?.kind === "file" ? (stats.size ?? 0) : await sizeIn(files, from.path);
  const info: Info = { path: from.path, kind, at, size, ...(by && { by }) };
  const content = contentOf({ id, path: from.path });
  if (!(await files.exists(`${ROOT}/.gitignore`)))
    await writeText(files, `${ROOT}/.gitignore`, "*\n");
  let moving: boolean | undefined;
  try {
    await writeText(files, `${ROOT}/${id}/info.json`, JSON.stringify(info));
    await files.mkdir(`${ROOT}/${id}/file`);
    moving = true;
    moving = await files.move(from.path, content);
    if (!moving) throw new Error("the storage refused the move");
  } catch (e) {
    const there = await files.exists(content).catch(() => true);
    const left = await files.exists(from.path).catch(() => true);
    // a move done whose answer got lost (a storage elsewhere, a time limit) is a move done
    if (left || !there) {
      // it says why, and that nothing was done: a folder whose `.git` the browser keeps in its place
      if (left && !there && isStorageError(e)) {
        await files.remove(`${ROOT}/${id}`).catch(() => false);
        throw e;
      }
      // a folder closed to us, which a disk does not move, is removed by it when it is empty alone
      if (
        left &&
        !there &&
        kind === "directory" &&
        (await nothingIn(files, from.path).catch(() => false))
      ) {
        await files.remove(`${ROOT}/${id}`).catch(() => false);
        return (await files.remove(from.path)) ? "" : undefined;
      }
      console.error(`${from.uri} did not go to the trash:`, e);
      // A part of it may be there (S3 moves object by object), or may still come when the storage goes
      // on without us: what says where it was is kept, and the entry is listed once it holds something.
      if (!moving && !there) await files.remove(`${ROOT}/${id}`).catch(() => false);
      else await wake(ctx.workspace, at + KEEP);
      return undefined;
    }
    console.error(`${from.uri} went to the trash, and its storage said:`, e);
  }
  await wake(ctx.workspace, at + KEEP);
  ctx.workspace.publish(TrashChanged, {});
  return refOf({ id, mount });
}

/** The instance's alarm comes at `at`, or sooner when it was to. */
const wake = (workspace: Workspace, at: number) =>
  workspace
    .requireFor(Storage, undefined)
    .wakeForTrash(at)
    .catch((e) => console.error("the trash is emptied later:", e));

/** What a storage's trash holds, by id: nothing where there is none, or the storage is out of reach. */
async function idsIn(files: FilesApi): Promise<{ id: string; at: number }[]> {
  const out: { id: string; at: number }[] = [];
  for await (const e of files.list(ROOT)) {
    const id = e.path.slice(ROOT.length + 1);
    const at = e.kind === "directory" ? timeOf(id) : undefined;
    if (at !== undefined) out.push({ id, at });
  }
  return out;
}

/** The entry `id`; undefined where nothing of what it names is there. */
async function infoOf(mount: Mount, id: string): Promise<Kept | undefined> {
  const files = rawOf(mount);
  try {
    const info = JSON.parse((await tryReadText(files, `${ROOT}/${id}/info.json`)) ?? "") as Info;
    // the storage may be a folder that others write in: a path that leads elsewhere is no entry
    const names = String(info.path).split("/").slice(1);
    if (!names.length || names.some((n) => !n || n === "." || n === "..")) return undefined;
    if (inTrash(info.path)) return undefined;
    const path = `/${names.join("/")}`;
    if (!(await files.exists(contentOf({ id, path })))) return undefined;
    const at = timeOf(id) ?? 0;
    return {
      ...info,
      path,
      at,
      size: Number(info.size) || 0,
      id,
      mount,
      files,
      uri: uriIn(mount, path),
    };
  } catch {
    return undefined; // half written, or not ours
  }
}

/** Every entry that can still come back, of every storage that answers, the newest first. */
async function keptIn(workspace: Workspace): Promise<Kept[]> {
  const all = await Promise.all(
    workspace.mounts().map(async (mount) => {
      try {
        const files = rawOf(mount);
        if (!(await files.exists(ROOT))) return [];
        const ids = (await idsIn(files)).filter(({ at }) => at > Date.now() - KEEP);
        const out: (Kept | undefined)[] = [];
        // so many at once: each is two requests to the storage
        for (let i = 0; i < ids.length; i += 20)
          out.push(...(await Promise.all(ids.slice(i, i + 20).map(({ id }) => infoOf(mount, id)))));
        return out.filter((kept) => kept !== undefined);
      } catch (e) {
        console.error(`the trash of ${mount.root} can't be read:`, e);
        return [];
      }
    }),
  );
  return all.flat().sort((a, b) => b.at - a.at);
}

/** What the caller may do where an entry was. */
const accessOf = (ctx: Ctx) => {
  const access = ctx.caller && ctx.workspace.require(Access).of({ caller: ctx.caller });
  return (uri: string) => (access ? access(uri) : "admin");
};
const writes = (access: string) => access === "write" || access === "admin";

/** Whether the caller may write at every place that `kept` holds something of. */
async function holdsTheirs(ctx: Ctx, kept: Kept): Promise<boolean> {
  const may = accessOf(ctx);
  if (!writes(may(kept.uri))) return false;
  if (!ctx.caller || kept.kind === "file") return true;
  const content = contentOf(kept);
  for await (const e of kept.files.list(content, { recursive: true }))
    if (!writes(may(uriIn(kept.mount, kept.path + e.path.slice(content.length))))) return false;
  return true;
}

/** The entry `ref` names; refused as missing where the caller may not see its place. */
async function found(ctx: Ctx, ref: string): Promise<Kept> {
  const at = ref.indexOf("@");
  const [id, name] = [ref.slice(0, at), ref.slice(at + 1)];
  const mount = ctx.workspace.mounts().find((m) => m.name === name);
  const time = timeOf(id);
  const kept =
    mount && time !== undefined && time > Date.now() - KEEP ? await infoOf(mount, id) : undefined;
  if (!kept || accessOf(ctx)(kept.uri) === "hidden")
    throw new Refusal("not-in-trash", {}, "It is no longer in the trash");
  return kept;
}

const notYours = (kept: Kept) =>
  new Refusal("not-yours", { name: nameOf(kept.uri) }, "You may not change {name}");

async function makeFolder(files: FilesApi, path: string): Promise<void> {
  if (!path || path === "/" || (await files.exists(path))) return;
  await makeFolder(files, path.slice(0, path.lastIndexOf("/")));
  await files.mkdir(path);
}

/** Whether the access rules say the same of `to` as of where `kept` was, for everybody, in every folder
 * and file of it: no rule names one of the two alone. */
async function sameRules(ctx: Ctx, kept: Kept, to: string): Promise<boolean> {
  const access = ctx.workspace.require(Access);
  const same = (a: string, b: string) =>
    !access.covers || (access.covers(a, b) && access.covers(b, a));
  if (!same(kept.uri, to)) return false;
  if (kept.kind === "file") return true;
  const content = contentOf(kept);
  for await (const e of kept.files.list(content, { recursive: true })) {
    const inside = e.path.slice(content.length).split("/").filter(Boolean);
    if (!same(inside.reduce(childUri, kept.uri), inside.reduce(childUri, to))) return false;
  }
  return true;
}

/** Puts an entry back where it was, or beside what took its name since; its address. */
async function restore(ctx: Ctx, ref: string): Promise<string> {
  const kept = await found(ctx, ref);
  if (!(await holdsTheirs(ctx, kept))) throw notYours(kept);
  const { workspace } = ctx;
  // another storage may be mounted over its place since: a path there is none of this one's
  const placed = (uri: string) => {
    const at = locate(workspace, uri);
    if (at.resource.mount === kept.mount) return at;
    throw new Refusal(
      "covered",
      { name: nameOf(kept.uri) },
      "Another storage is at the place of {name} now: unmount it first",
    );
  };
  placed(kept.uri);
  let to = kept.uri;
  if (await kept.files.exists(kept.path)) {
    const folder = parentUri(kept.uri);
    to = childUri(folder, await freeName(workspace, folder, nameOf(kept.uri)));
    // a rule that names it, or something in it, does not name this one: nobody is to read or write
    // more by it
    if (!(await sameRules(ctx, kept, to)) || !writes(accessOf(ctx)(to)))
      throw new Refusal(
        "taken",
        { name: nameOf(kept.uri) },
        "Another {name} is there now: rename it first",
      );
  }
  const target = placed(to);
  await makeFolder(kept.files, kept.path.slice(0, kept.path.lastIndexOf("/")));
  const moved = await kept.files.move(contentOf(kept), target.path).catch((e) => {
    console.error(`${kept.uri} did not come back:`, e);
    return false;
  });
  if (!moved)
    throw new Refusal("not-restored", { name: nameOf(kept.uri) }, "{name} did not come back");
  await kept.files
    .remove(`${ROOT}/${kept.id}`)
    .catch((e) => console.error(`${ref} is left in the trash, empty:`, e));
  target.resource.changed();
  workspace.publish(TrashChanged, {});
  return target.uri;
}

/** Erases what is older than `KEEP_DAYS`; in how long (ms) to look again, null with nothing left. */
async function letGo(workspace: Workspace): Promise<number | null> {
  const now = Date.now();
  const times: number[] = [];
  let any = false;
  for (const mount of workspace.mounts())
    try {
      const files = rawOf(mount);
      if (!(await files.exists(ROOT))) continue;
      for (const { id, at } of await idsIn(files))
        if (at > now - KEEP) times.push(at + KEEP);
        else any = (await files.remove(`${ROOT}/${id}`)) || any;
    } catch (e) {
      console.error(`the trash of ${mount.root} is emptied later:`, e);
      times.push(now + DAY);
    }
  if (any) workspace.publish(TrashChanged, {});
  return times.length ? Math.max(0, Math.min(...times) - now) : null;
}

/** The workspaces awake here, by their runtime: the instance's alarm asks for theirs. */
const awake = new Map<string, Workspace>();
/** The alarm's call (`Fragment.answer`). */
export const answer = async (op: string, [runtime]: unknown[]): Promise<number | null> => {
  const workspace = op === "trash" ? awake.get(String(runtime)) : undefined;
  if (!workspace) throw new Error(`Nothing answers "${op}" here`);
  return letGo(workspace);
};

const trashedOf = (kept: Kept): Trashed => ({
  ref: refOf(kept),
  uri: kept.uri,
  kind: kept.kind,
  size: kept.size,
  deleted: kept.at,
  gone: kept.at + KEEP,
  ...(kept.by && { by: kept.by }),
});

export const trash = () => [
  command(ListTrash, async (ctx) => {
    const may = accessOf(ctx);
    const seen = (await keptIn(ctx.workspace)).filter((kept) => may(kept.uri) !== "hidden");
    return { entries: seen.map(trashedOf) };
  }),
  command(
    RestoreFromTrash,
    refusing(RestoreFromTrash, async (ctx, { refs }) => {
      const restored: string[] = [];
      const errors: unknown[] = [];
      // one that can't come back keeps none of the others
      for (const ref of refs)
        try {
          restored.push(await restore(ctx, ref));
        } catch (e) {
          if (!(e instanceof Refusal)) console.error(`${ref} did not come back:`, e);
          errors.push(e);
        }
      if (!restored.length && errors.length) throw errors[0];
      return { restored, ...(errors.length && { left: errors.length }) };
    }),
  ),
  command(
    EmptyTrash,
    refusing(EmptyTrash, async (ctx, { refs, confirm = true }) => {
      const may = accessOf(ctx);
      const all = refs
        ? await Promise.all(refs.map((ref) => found(ctx, ref)))
        : (await keptIn(ctx.workspace)).filter((kept) => writes(may(kept.uri)));
      const theirs: Kept[] = [];
      for (const kept of all)
        if (await holdsTheirs(ctx, kept)) theirs.push(kept);
        else if (refs) throw notYours(kept);
      const [first] = theirs;
      if (!first) return { erased: 0 };
      if (confirm) {
        const names = listed(theirs.map((kept) => shownPath(kept.uri)));
        const { choice } = await ask(ctx, {
          title:
            theirs.length === 1
              ? await ctx.t("trash.erase.title", "Delete {name} for good?", {
                  name: nameOf(first.uri),
                })
              : await ctx.t("trash.erase.titleMany", "Delete {count} items for good?", {
                  count: theirs.length,
                }),
          message: `${names}\n\n${await ctx.t("delete.message", "This cannot be undone.")}`,
          choices: [
            {
              id: "erase",
              label: await ctx.t("trash.erase.ok", "Delete for Good"),
              variant: "destructive",
            },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (choice !== "erase") return { erased: 0 };
      }
      let erased = 0;
      for (const { files, id } of theirs) if (await files.remove(`${ROOT}/${id}`)) erased += 1;
      ctx.workspace.publish(TrashChanged, {});
      return { erased };
    }),
  ),
  command(
    ShowTrash,
    async (ctx) => {
      const user = userOf(ctx) ?? "";
      return {
        surfaceId: await ctx
          .get(Views)
          .open({ id: trashView(user), type: TRASH_TYPE, params: { user } }),
      };
    },
    { menu: { menu: "view", order: 9, icon: "trash-2" } },
  ),
  trashType,
];

// ---- the view ---------------------------------------------------------------------------------

const sizeOf = (locale: string, bytes: number) => {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"];
  let [value, unit] = [bytes, 0];
  for (; value >= 1024 && unit < units.length - 1; unit++) value /= 1024;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[unit] as string,
    unitDisplay: unit ? "short" : "long", // "479 bytes", "36.3 kB"
    maximumFractionDigits: 1,
  }).format(value);
};

/** What the view's member may do where an entry was; undefined once they are no longer one. */
function memberAccess(ctx: Ctx, user: string): ((uri: string) => string) | undefined {
  if (!user) return () => "admin";
  try {
    const { level } = ctx.runtime.member(user);
    const may = ctx.get(Access).ofMember?.(user);
    return (uri) => may?.(uri) ?? level;
  } catch {
    return undefined;
  }
}

const trashType = viewType({
  type: TRASH_TYPE,
  title: "Trash",
  icon: "trash-2",
  place: [
    { beside: "system.explorer/explorer", side: "tab" },
    { zone: "side", width: 340 },
  ],
  on: [TrashChanged],
  data: ["intro", "empty", "all", "rows", "more", "status"],
  async load({ data, params }, ctx) {
    const may = memberAccess(ctx, String(params?.user ?? ""));
    const kept = may
      ? (await keptIn(ctx.workspace)).filter(({ uri }) => may(uri) !== "hidden")
      : [];
    const locale = ctx.workspace.registry.has(L10n.id) ? await ctx.get(L10n).locale() : "en";
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    const days = new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" });
    const size = kept.reduce((sum, k) => sum + k.size, 0);
    data.intro = kept.length
      ? await ctx.t(
          "trash.intro",
          "Items: {count}, {size}. Each is deleted for good {days} after it came here.",
          { count: kept.length, size: sizeOf(locale, size), days: days.format(KEEP_DAYS) },
        )
      : await ctx.t(
          "trash.none",
          "The trash is empty. Files, folders and notes that you delete stay here for {days}.",
          {
            days: days.format(KEEP_DAYS),
          },
        );
    data.all = kept.some(({ uri }) => writes(may?.(uri) ?? ""))
      ? [{ label: await ctx.t("trash.empty", "Empty Trash…") }]
      : [];
    const [back, erase] = [
      await ctx.t("trash.restore", "Restore"),
      await ctx.t("trash.erase", "Delete for Good…"),
    ];
    data.rows = await Promise.all(
      kept.slice(0, SHOWN).map(async (k) => ({
        name: nameOf(k.uri),
        where: await ctx.t("trash.from", "From {folder}", { folder: shownPath(parentUri(k.uri)) }),
        when: await ctx.t("trash.when", "Deleted {date}, {size}, {days} left", {
          date: date.format(k.at),
          size: sizeOf(locale, k.size),
          days: days.format(Math.max(1, Math.ceil((k.at + KEEP - Date.now()) / DAY))),
        }),
        buttons: writes(may?.(k.uri) ?? "")
          ? [
              { label: back, go: "restore", ref: refOf(k) },
              { label: erase, go: "erase", ref: refOf(k) },
            ]
          : [],
      })),
    );
    data.more =
      kept.length > SHOWN
        ? await ctx.t("trash.more", "and {count} older ones", { count: kept.length - SHOWN })
        : "";
    data.status ??= "";
  },
  components: () => [
    column("root", ["intro", "all", "status", "rows", "more"]),
    text("intro", bind("/intro"), "caption"),
    list("all", "empty", "/all"),
    ...act("empty", bind("label"), "empty", {}),
    text("status", bind("/status"), "caption"),
    list("rows", "row", "/rows"),
    column("row", ["name", "where", "when", "buttons"]),
    text("name", bind("name"), "h5"),
    text("where", bind("where"), "caption"),
    text("when", bind("when"), "caption"),
    {
      id: "buttons",
      component: "Row",
      align: "center",
      children: { path: "buttons", componentId: "go" },
    },
    ...act("go", bind("label"), "go", { go: bind("go"), ref: bind("ref") }),
    text("more", bind("/more"), "caption"),
  ],
  actions: {
    async go({ object, input, ctx }) {
      const refs = [String(input.ref)];
      const r =
        input.go === "restore"
          ? await ctx.command(RestoreFromTrash).settle({ refs })
          : await ctx.command(EmptyTrash).settle({ refs });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async empty({ object, ctx }) {
      const r = await ctx.command(EmptyTrash).settle({});
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});

/** Keeps the workspace at hand for the instance's alarm, while it is awake. */
export function start({ workspace }: Ctx) {
  awake.set(workspace.id, workspace);
  return () => {
    if (awake.get(workspace.id) === workspace) awake.delete(workspace.id);
  };
}
