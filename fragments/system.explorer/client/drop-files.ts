// Files of the computer dropped on a folder of the explorer or of a file panel: the runtime says the
// name each gets there (`PlaceFiles`: what the folder has already is asked about once), then the
// page sends them, in several uploads when they are large or many.

import { toBase64 } from "@statewalker/core.sdk";
import { type Dropped, droppedFiles } from "@statewalker/core.shell.browser";
import { notifyError, rt, run } from "@statewalker/core.shell.browser/connection";
import { PlaceFiles, Upload } from "@statewalker/system.files/api";

/** An upload holds at most this much, unless one file is larger. */
const BYTES = 8 * 1024 * 1024;
const FILES = 200;

/** `files` in runs of at most `FILES` and `BYTES`. */
export function batches(files: Dropped["files"]): Dropped["files"][] {
  const out: Dropped["files"][] = [];
  let size = 0;
  for (const f of files) {
    const last = out.at(-1);
    if (last && last.length < FILES && size + f.file.size <= BYTES) {
      last.push(f);
      size += f.file.size;
    } else {
      out.push([f]);
      size = f.file.size;
    }
  }
  return out;
}

/** Puts what was dropped or chosen into the folder `to`. */
export async function sendFiles(
  { files, folders }: Dropped,
  to: string,
  sending: (count: number) => string,
) {
  if (!files.length && !folders.length) return;
  const { folder, names } = await run(PlaceFiles, {
    uri: to,
    files: files.map((f) => f.path),
    folders,
  });
  const placed = (path: string) => {
    const [first = "", ...rest] = path.split("/");
    const name = Object.hasOwn(names, first) ? names[first] : undefined;
    return name && [name, ...rest].join("/");
  };
  const kept = files.flatMap(({ path, file }) => {
    const at = placed(path);
    return at ? [{ path: at, file }] : [];
  });
  const made = folders.flatMap((path) => placed(path) ?? []);
  if (!kept.length && !made.length) return;
  const parts = batches(kept);
  if (parts.length > 1)
    void rt("run", "system.workbench/notify", { level: "info", message: sending(kept.length) });
  for (const [i, part] of (parts.length ? parts : [[]]).entries()) {
    const read = part.map(async ({ path, file }) => ({
      name: path,
      base64: toBase64(new Uint8Array(await file.arrayBuffer())),
    }));
    await run(Upload, {
      uri: folder,
      files: await Promise.all(read),
      ...(i === 0 && made.length ? { folders: made } : {}),
      // their names are settled
      onClash: "replace",
    });
  }
}

/** What a folder does with files dropped on it (`useDrop`'s `onFiles`). `t`: the page's texts. */
export const takeFiles =
  (t: (key: string, english: string, params?: Record<string, unknown>) => string) =>
  (dropped: DataTransfer, to: string): void => {
    const read = droppedFiles(dropped); // now, in the drop
    const sending = (count: number) => t("drop.sending", "Uploading {count} files…", { count });
    void read.then((all) => sendFiles(all, to, sending)).catch(notifyError);
  };
