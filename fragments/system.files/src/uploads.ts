// Files that come from a person's computer (the page's Upload item, files dropped on a folder):
// where each goes in the folder that takes them, and their writing. A file may stand in folders of
// its own ("photos/2026/a.jpg"), made with it. A name the folder has already is asked about once
// for all of them, and nothing there is ever emptied: a folder that is replaced takes the new files
// beside those it has.

import { Access, type Ctx, fromBase64, shownPath } from "@statewalker/core.sdk";
import { FileContent, LARGEST_FILE, type OnClash } from "./api.js";
import { Refusal } from "./failures.js";
import { ask, childUri, freeName, kindOf, listed, locate } from "./ops.js";

/** An entry of the folder that takes the files: a file, or a folder of files. */
export interface Incoming {
  name: string;
  folder: boolean;
}

/** The largest file a command carries in its JSON; the bytes of a larger one go by the content route. */
export const INLINE_BYTES = 8 * 1024 * 1024;

/** A file of an upload: with its bytes, or its size when they follow by the content route. */
export interface Sent {
  name: string;
  base64?: string;
  size?: number;
}

/** Bytes as megabytes, with one decimal at most. */
export const inMB = (bytes: number) => Math.round(bytes / 104857.6) / 10;

/** The files that are not too large; `tell` gets a text about each of the others. */
export async function fitting(
  ctx: Pick<Ctx, "t">,
  files: Sent[],
  tell: (message: string) => void,
): Promise<Sent[]> {
  const fits = (f: Sent) => (f.size ?? 0) <= LARGEST_FILE;
  for (const { name, size = 0 } of files.filter((f) => !fits(f)))
    tell(
      await ctx.t(
        "upload.too-large",
        'The file "{name}" was not uploaded: it is {size} MB, and one file can have {max} MB at most.',
        { name, size: inMB(size), max: inMB(LARGEST_FILE) },
      ),
    );
  return files.filter(fits);
}

/** The segments of a file's name or path in the folder; refused when one is no name. */
function segments(path: string): string[] {
  const out = path.split("/");
  if (out.some((name) => !name.trim() || name === "." || name === ".."))
    throw new Refusal("not-a-name", { name: path }, 'Not a name: "{name}"');
  return out;
}

/** The entries of the folder itself that `files` and `folders` (paths) make. */
export function incomingOf(files: string[], folders: string[] = []): Incoming[] {
  const out = new Map<string, boolean>();
  const add = (path: string, folder: boolean) => {
    const [name = "", ...rest] = segments(path);
    out.set(name, out.get(name) || folder || rest.length > 0);
  };
  for (const path of files) add(path, false);
  for (const path of folders) add(path, true);
  return [...out].map(([name, folder]) => ({ name, folder }));
}

/** The most files asked about one by one. */
const EACH = 20;

/** The name each entry gets in `folder`: its own, a free one, or none when it is left out. What is
 * there already is `onClash`'s, or asked: once for all, or for each. */
export async function place(
  ctx: Ctx,
  folder: string,
  incoming: Incoming[],
  onClash?: OnClash,
): Promise<Record<string, string>> {
  const at = locate(ctx, folder);
  if ((await kindOf(at)) !== "directory")
    throw new Refusal("not-a-folder", { uri: folder }, "{uri} is not a folder");
  const kinds = new Map<string, "file" | "directory">();
  for (const { name } of incoming) {
    const target = childUri(folder, name);
    ctx.get(Access).assert(target, "write", ctx);
    const kind = await kindOf(locate(ctx, target));
    if (kind) kinds.set(name, kind);
  }
  const taken = [...kinds.keys()];
  let choice: string | undefined = onClash;
  let each: Record<string, string | boolean> = {};
  if (taken.length && !choice) {
    const names = listed(taken);
    const title =
      taken.length === 1
        ? await ctx.t("clash.title", '"{name}" exists', { name: taken[0] })
        : await ctx.t("upload.clash.title", "{count} of them exist already", {
            count: taken.length,
          });
    const words = {
      replace: await ctx.t("clash.replace", "Replace"),
      keep: await ctx.t("clash.keep", "Keep Both"),
      skip: await ctx.t("clash.skip", "Skip"),
    };
    const answer = await ask(ctx, {
      title,
      message: await ctx.t(
        "upload.clash.message",
        "{folder} already has: {names}. Replace, keep both, or skip?",
        { folder: shownPath(folder), names },
      ),
      choices: [
        {
          id: "replace",
          label: words.replace,
          variant: "destructive",
        },
        { id: "keep", label: words.keep, variant: "primary" },
        { id: "skip", label: words.skip },
        ...(taken.length > 1 && taken.length <= EACH
          ? [{ id: "each", label: await ctx.t("clash.each", "Choose for Each…") }]
          : []),
      ],
    });
    choice = answer.choice;
    if (choice === "each") {
      const options = Object.entries(words).map(([value, label]) => ({ value, label }));
      const one = await ask(ctx, {
        title,
        // by number: a file may have any name
        inputs: taken.map((name, i) => ({
          name: `file-${i}`,
          label: name,
          type: "select" as const,
          value: "keep",
          options,
        })),
        choices: [
          { id: "ok", label: await ctx.t("clash.apply", "Apply"), variant: "primary" },
          { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
        ],
      });
      if (one.choice !== "ok") choice = "cancel";
      else each = Object.fromEntries(taken.map((name, i) => [name, one.values[`file-${i}`] ?? ""]));
    }
  }
  const out: [string, string][] = [];
  // names no other of them may get: "a copy.txt" may come in beside "a.txt"
  const given = new Set(incoming.map((i) => i.name));
  for (const { name, folder: isFolder } of incoming) {
    const kind = kinds.get(name);
    const chosen = choice === "each" ? each[name] : choice;
    // a file never takes a folder's place, nor a folder a file's
    const fits = (kind === "directory") === isFolder;
    if (!kind || (chosen === "replace" && fits)) out.push([name, name]);
    else if (chosen === "keep" || chosen === "replace") {
      const free = await freeName(ctx, folder, name, given);
      given.add(free);
      out.push([name, free]);
    }
  }
  return Object.fromEntries(out);
}

/** Writes the files and the folders in `folder`, each under the name its first segment got
 * (`names`); returns the files' URIs, and where those wait that came without their bytes. */
export async function writeAll(
  ctx: Ctx,
  folder: string,
  files: Sent[],
  folders: string[],
  names: Record<string, string>,
): Promise<{ uris: string[]; waiting: { name: string; uri: string }[] }> {
  const targetOf = (path: string) => {
    const [first = "", ...rest] = segments(path);
    const name = Object.hasOwn(names, first) ? names[first] : undefined;
    if (!name) return undefined;
    const uri = [name, ...rest].reduce(childUri, folder);
    ctx.get(Access).assert(uri, "write", ctx);
    return locate(ctx, uri);
  };
  for (const path of folders) {
    const at = targetOf(path);
    if (!at) continue;
    await at.files.mkdir(at.path);
    at.resource.changed();
  }
  const uris: string[] = [];
  const waiting: { name: string; uri: string }[] = [];
  for (const file of files) {
    const at = targetOf(file.name);
    if (!at) continue;
    if (file.base64 === undefined) waiting.push({ name: file.name, uri: at.uri });
    else {
      await at.resource.require(FileContent).write(fromBase64(file.base64));
      uris.push(at.uri);
    }
  }
  return { uris, waiting };
}
