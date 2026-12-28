// PROTOTYPE: the page's part of the menu items that need a page (`MenuItem.page`). "upload" picks
// files (in the click, a user gesture, as the browser requires) and passes them to the item's
// command as base64; "download" runs the item's command and saves the `{ name, base64 }` it
// answers; "copy" runs the item's command and writes the text it answers (`text`, else `uri`) to
// the clipboard; "reconnect" asks the browser for access to a picked folder again (in the click)
// before its command opens the mount anew. The commands run on the runtime like any other, so an agent or the JSON API calls them
// with the files itself. An error becomes a notification, as a menu's run does.

import { fromBase64, toBase64 } from "@statewalker/core.sdk";
import { rt } from "./platform.js";
import { grantFolder } from "./storages.js";

export interface PageItem {
  command: string;
  args?: Record<string, unknown>;
  page?: string;
}

const fileBase64 = async (file: Blob) => toBase64(new Uint8Array(await file.arrayBuffer()));

const pick = () =>
  new Promise<File[]>((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });

const save = (name: string, base64: string) => {
  const bytes = fromBase64(base64);
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([bytes])),
    download: name,
  });
  a.click();
  URL.revokeObjectURL(a.href);
};

/** Asks for access to the picked folder that the mount of `uri` is, if it is one. A folder this
 * browser does not hold is left to the command: its answer says where the folder is. */
async function grantMount(uri: string) {
  type Mounted = {
    name: string;
    mountPoint?: string;
    files?: { backend: string; handle?: string };
  };
  const { mounts } = (await rt("describe")) as { mounts: (string | Mounted)[] };
  const at = uri.replace(/^resource:\/\//, "");
  const mount = mounts.find(
    (m): m is Mounted => typeof m !== "string" && (m.mountPoint ?? m.name) === at,
  );
  if (mount?.files?.backend === "page-local" && mount.files.handle)
    await grantFolder(mount.files.handle);
}

/** Says an error in a notification. */
export const notifyError = (e: unknown) =>
  rt("run", "system.workbench/notify", {
    level: "error",
    message: String((e as Error)?.message ?? e),
  });

/** Runs `item` if it is a page item (`uri`: a context menu's entry); false if it is not, for the
 * caller to run it as usual. */
export function runPageItem(item: PageItem, uri?: string): boolean {
  const args = { ...(item.args ?? {}), ...(uri ? { uri } : {}) };
  if (item.page === "upload") {
    const picked = pick(); // now, in the click
    void (async () => {
      const files = await picked;
      if (!files.length) return;
      const sent = await Promise.all(
        files.map(async (f) => ({ name: f.name, base64: await fileBase64(f) })),
      );
      await rt("run", item.command, { ...args, files: sent });
    })().catch(notifyError);
    return true;
  }
  if (item.page === "download") {
    void (async () => {
      const { name, base64 } = (await rt("run", item.command, args)) as {
        name: string;
        base64: string;
      };
      save(name, base64);
    })().catch(notifyError);
    return true;
  }
  if (item.page === "reconnect") {
    void grantMount(uri ?? "")
      .then(() => rt("run", item.command, args))
      .catch(notifyError);
    return true;
  }
  if (item.page === "copy") {
    const clipboard = navigator.clipboard as Clipboard | undefined;
    const answer = (async () => {
      const a = (await rt("run", item.command, args)) as { text?: string; uri?: string };
      const text = a?.text ?? a?.uri;
      if (typeof text !== "string") throw new Error(`${item.command} answered no text to copy`);
      return text;
    })();
    if (!clipboard) {
      void answer
        .then(() => {
          throw new Error("This page has no clipboard (it needs https or localhost)");
        })
        .catch(notifyError);
      return true;
    }
    // Started now, in the click: Safari allows a write only within the gesture, so the text is
    // promised to it (a ClipboardItem); without ClipboardItem, written when it comes.
    const written =
      typeof ClipboardItem === "function" && clipboard.write
        ? clipboard.write([
            new ClipboardItem({
              "text/plain": answer.then((t) => new Blob([t], { type: "text/plain" })),
            }),
          ])
        : answer.then((t) => clipboard.writeText(t));
    void written.catch(notifyError);
    return true;
  }
  return false;
}
