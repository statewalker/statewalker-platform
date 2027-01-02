// What an agent or a person is told of the files (`Overview`): only as they may read them. The folders
// are made of the files the caller sees, and a summary belongs to exactly the files it was made from,
// so one that rests on a file hidden from them is not found.

import {
  Access,
  type Ctx,
  childUri,
  fail,
  isFail,
  plainUri,
  type Workspace,
  within,
} from "@statewalker/core.sdk";
import { ListDocuments, SUFFIX } from "@statewalker/fragment.collections/api";
import { type Choice, type Entry, type Kept, LIMIT, Overview, SIZE, Visible } from "./api.js";
import { Summaries, summariesOf } from "./summaries.js";
import {
  collectionKey,
  type Folder,
  fileKey,
  folderIn,
  nameIn,
  type TextFile,
  treeOf,
} from "./tree.js";

interface Asked {
  from?: number;
  limit?: number;
  size?: number;
}
interface Told {
  uri: string;
  path: string;
  kind: Entry["kind"];
  key?: string;
  files?: number;
}
const least = 80;

/** `text`, cut after a word when it is longer than `size`. */
const cut = (text: string, size: number) =>
  text.length <= size ? text : `${text.slice(0, size).replace(/\s\S*$/, "")}…`;

/** Who asks: what they may see is asked of `visible`, as them. */
interface Asker {
  workspace: Workspace;
  visible(uris: string[]): Promise<string[]>;
}
const askerOf = (ctx: Ctx): Asker => ({
  workspace: ctx.workspace,
  visible: (uris) => ctx.get(Visible).visible(uris),
});

/** The files of a project that the caller may read, those under `prefix` alone. `now`: as they were
 * last read. */
async function seenOf(
  asker: Asker,
  project: string,
  choice: Choice,
  prefix = "",
  now = false,
): Promise<TextFile[]> {
  const files = (await summariesOf(asker.workspace).files(project, choice, now)).filter((f) =>
    prefix ? within(f.path, prefix) : true,
  );
  const uriOf = (f: TextFile) => childUri(project, f.path);
  const seen = new Set(await asker.visible(files.map(uriOf)));
  return files.filter((f) => seen.has(uriOf(f)));
}

/** The project among `places` that holds `at`: the innermost. */
const holderOf = (at: string, places: Iterable<string>) =>
  [...places].filter((p) => within(at, p)).sort((a, b) => b.length - a.length)[0];

/** The summaries of the files and folders at `uris`, as they are now, to who may see them; nothing
 * of one that has none. */
export async function summariesAt(
  workspace: Workspace,
  uris: readonly string[],
  caller: string | undefined,
): Promise<Record<string, string>> {
  const own = summariesOf(workspace);
  const on = new Map((await own.projects()).map(({ project, choice }) => [project, choice]));
  if (!on.size) return {};
  const asker = {
    workspace,
    visible: (all: string[]) => workspace.requireFor(Visible, caller).visible(all),
  };
  const places = [...(await own.places()).keys()];
  const keys = await Promise.all(
    uris.map(async (uri): Promise<[string, string][]> => {
      const at = plainUri(uri).replace(/\/+$/, "");
      const project = holderOf(at, places);
      const choice = project === undefined ? undefined : on.get(project);
      if (project === undefined || !choice) return [];
      const path = at.slice(project.length + 1);
      const seen = await seenOf(asker, project, choice, path, true);
      const file = seen.find((f) => f.path === path);
      const key = file ? fileKey(file.hash) : folderIn(treeOf(seen), path)?.key;
      return key ? [[uri, key]] : [];
    }),
  );
  const kept = await own.kept(keys.flat().map(([, key]) => key));
  return Object.fromEntries(
    keys.flat().flatMap(([uri, key]) => {
      const one = kept.get(key);
      return one && !one.failed ? [[uri, one.text]] : [];
    }),
  );
}

/** `user` as one who asks, where the runtime does it for them (a view of theirs is loaded). */
export function memberAsks(ctx: Ctx, user: string): Asker {
  const at = user ? ctx.workspace.require(Access).ofMember?.(user) : undefined;
  return {
    workspace: ctx.workspace,
    visible: async (uris) => (at ? uris.filter((uri) => at(uri) !== "hidden") : uris),
  };
}

export async function overview(
  ctx: Ctx,
  { uri, ...asked }: Asked & { uri?: string },
  asker: Asker = askerOf(ctx),
) {
  const own = summariesOf(ctx.workspace);
  const on = await own.projects();
  const nothing = () => fail(Overview, "nothing-there", {});

  /** The summary under `key`, and those of `entries`, as many as were asked for. */
  const told = async (key: string | undefined, entries: Told[], at = uri) => {
    const { from = 0, limit = LIMIT, size = SIZE } = asked;
    const shown = entries.slice(from, from + limit);
    const share = Math.max(least, Math.floor(size / Math.max(1, shown.length)));
    const all = [...(key ? [key] : []), ...shown.flatMap((e) => e.key ?? [])];
    const kept = await own.kept(all);
    const good = (k: string | undefined): Kept | undefined => {
      const one = k ? kept.get(k) : undefined;
      return one && !one.failed ? one : undefined;
    };
    const main = good(key);
    const more = entries.length - from - shown.length;
    const making = key && !kept.has(key) && (await own.coming());
    return {
      ...(at === undefined ? {} : { uri: at }),
      state: main ? ("ready" as const) : making ? ("making" as const) : ("none" as const),
      ...(main ? { summary: main.text } : {}),
      ...(main?.questions?.length ? { questions: main.questions } : {}),
      ...(main?.partly ? { partly: true } : {}),
      entries: shown.map(({ key, ...entry }): Entry => {
        const text = good(key)?.text;
        return { ...entry, ...(text ? { summary: cut(text, share) } : {}) };
      }),
      ...(more > 0 ? { more } : {}),
    };
  };
  const inside = (project: string, folder: Folder): Told[] => [
    ...folder.folders.map((f) => ({
      uri: childUri(project, f.path),
      path: `${f.name}/`,
      kind: "folder" as const,
      files: f.count,
      ...(f.key ? { key: f.key } : {}),
    })),
    ...folder.files.map((f) => ({
      uri: childUri(project, f.path),
      path: nameIn(f.path),
      kind: "file" as const,
      key: fileKey(f.hash),
    })),
  ];
  /** The projects that `under` holds, as entries. */
  const projects = async (under?: string): Promise<Told[]> => {
    const all = await Promise.all(
      on
        .filter((p) => under === undefined || (p.project !== under && within(p.project, under)))
        .map(async ({ project, choice }): Promise<Told | undefined> => {
          const tree = treeOf(await seenOf(asker, project, choice));
          if (!tree.count) return undefined;
          const path = under === undefined ? project : project.slice(under.length + 1);
          const { count, key } = tree;
          return {
            uri: childUri(project, ""),
            path: `${path.replace(/^resource:\/\//, "")}/`,
            kind: "folder",
            files: count,
            ...(key ? { key } : {}),
          };
        }),
    );
    return all.flatMap((p) => p ?? []);
  };

  if (uri === undefined) return told(undefined, await projects());

  if (uri.endsWith(SUFFIX)) {
    if (!ctx.workspace.registry.command(ListDocuments.id)) return nothing();
    let found: { documents: { uri: string; path: string }[] };
    try {
      found = await ctx.runtime.run(ListDocuments, { collection: uri });
    } catch (e) {
      if (isFail(e, ListDocuments, "not-found") || isFail(e, ListDocuments, "not-a-collection"))
        return nothing();
      throw e;
    }
    const mine = new Set(await asker.visible(found.documents.map((d) => d.uri)));
    found = { documents: found.documents.filter((d) => mine.has(d.uri)) };
    const files = new Map<string, TextFile>();
    for (const { project, choice } of on)
      if (found.documents.some((d) => within(plainUri(d.uri), project)))
        for (const f of await own.files(project, choice)) files.set(`${project}/${f.path}`, f);
    // the documents are those the caller may read
    const documents = Summaries.documentsIn(found.documents, files);
    if (!documents.length) return { uri, state: "off" as const, entries: [] };
    return told(
      collectionKey(documents),
      found.documents.map((d) => {
        const file = files.get(plainUri(d.uri));
        return {
          uri: d.uri,
          path: d.path,
          kind: "file" as const,
          ...(file ? { key: fileKey(file.hash) } : {}),
        };
      }),
    );
  }

  const at = plainUri(uri).replace(/\/+$/, "");
  if (!(await ctx.get(Visible).visible([uri])).length) return nothing();
  const holder = holderOf(at, (await own.places()).keys());
  if (holder === undefined) return nothing();
  const held = await projects(at);
  const choice = on.find((p) => p.project === holder)?.choice;
  if (!choice) {
    if (held.length) return told(undefined, held);
    return { uri, state: "off" as const, entries: [] };
  }
  const path = at.slice(holder.length + 1);
  const seen = await seenOf(asker, holder, choice, path);
  const file = seen.find((f) => f.path === path);
  if (file) return told(fileKey(file.hash), []);
  const folder = folderIn(treeOf(seen), path);
  return folder ? told(folder.key, [...inside(holder, folder), ...held]) : told(undefined, held);
}
