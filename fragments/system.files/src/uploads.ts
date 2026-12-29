// Files that come from a person's computer (the page's Upload item, files dropped on a folder):
// where each goes in the folder that takes them, and their writing. A file may stand in folders of
// its own ("photos/2026/a.jpg"), made with it. A name the folder has already is asked about once
// for all of them, and nothing there is ever emptied: a folder that is replaced takes the new files
// beside those it has.

import { Access, type Ctx, fromBase64, shownPath } from "@statewalker/core.sdk";
import { FileContent, type OnClash } from "./api.js";
import { Refusal } from "./failures.js";
import { ask, childUri, freeName, kindOf, locate } from "./ops.js";

/** An entry of the folder that takes the files: a file, or a folder of files. */
export interface Incoming {
  name: string;
  folder: boolean;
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

const LISTED = 5;

/** The name each entry gets in `folder`: its own, a free one, or none when it is left out. What is
 * there already is `onClash`'s, or asked once for all. */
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
  if (taken.length && !choice) {
    const names = `${taken.slice(0, LISTED).join(", ")}${taken.length > LISTED ? ", …" : ""}`;
    const answer = await ask(ctx, {
      title:
        taken.length === 1
          ? await ctx.t("clash.title", '"{name}" exists', { name: taken[0] })
          : await ctx.t("upload.clash.title", "{count} of them exist already", {
              count: taken.length,
            }),
      message: await ctx.t(
        "upload.clash.message",
        "{folder} already has: {names}. Replace, keep both, or skip?",
        { folder: shownPath(folder), names },
      ),
      choices: [
        {
          id: "replace",
          label: await ctx.t("clash.replace", "Replace"),
          variant: "destructive",
        },
        { id: "keep", label: await ctx.t("clash.keep", "Keep Both"), variant: "primary" },
        { id: "skip", label: await ctx.t("clash.skip", "Skip") },
      ],
    });
    choice = answer.choice;
  }
  const out: [string, string][] = [];
  // names no other of them may get: "a copy.txt" may come in beside "a.txt"
  const given = new Set(incoming.map((i) => i.name));
  for (const { name, folder: isFolder } of incoming) {
    const kind = kinds.get(name);
    // a file never takes a folder's place, nor a folder a file's
    const fits = (kind === "directory") === isFolder;
    if (!kind || (choice === "replace" && fits)) out.push([name, name]);
    else if (choice === "keep" || choice === "replace") {
      const free = await freeName(ctx, folder, name, given);
      given.add(free);
      out.push([name, free]);
    }
  }
  return Object.fromEntries(out);
}

/** Writes the files and the folders in `folder`, each under the name its first segment got
 * (`names`); returns the files' URIs. */
export async function writeAll(
  ctx: Ctx,
  folder: string,
  files: { name: string; base64: string }[],
  folders: string[],
  names: Record<string, string>,
): Promise<string[]> {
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
  for (const file of files) {
    const at = targetOf(file.name);
    if (!at) continue;
    await at.resource.require(FileContent).write(fromBase64(file.base64));
    uris.push(at.uri);
  }
  return uris;
}
