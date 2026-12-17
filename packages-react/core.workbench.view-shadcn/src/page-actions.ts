// PROTOTYPE: the page's part of the menu items that need a page (`MenuItem.page`). "upload" picks
// files (in the click, a user gesture, as the browser requires) and passes them to the item's
// command as base64; "download" runs the item's command and saves the `{ name, base64 }` it
// answers; "copy" runs the item's command and writes the text it answers (`text`, else `uri`) to
// the clipboard. The commands run on the runtime like any other, so an agent or the JSON API calls them
// with the files itself. An error becomes a notification, as a menu's run does.

import { rt } from "./platform.js";

export interface PageItem {
  command: string;
  args?: Record<string, unknown>;
  page?: string;
}

const toBase64 = async (file: Blob) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

const pick = () =>
  new Promise<File[]>((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true });
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });

const save = (name: string, base64: string) => {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([bytes])),
    download: name,
  });
  a.click();
  URL.revokeObjectURL(a.href);
};

const notifyError = (e: unknown) =>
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
        files.map(async (f) => ({ name: f.name, base64: await toBase64(f) })),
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
  if (item.page === "copy") {
    void (async () => {
      const answer = (await rt("run", item.command, args)) as { text?: string; uri?: string };
      const text = answer?.text ?? answer?.uri;
      if (typeof text === "string") await navigator.clipboard.writeText(text);
    })().catch(notifyError);
    return true;
  }
  return false;
}
