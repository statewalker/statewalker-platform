// The explorer's client half: `FileTransfer`, what only a page can do. Upload sends each picked
// file to the runtime by URI (`FileContent.writeBase64` over the JSON API) into the explorer's
// current folder; Download fetches the selected file's bytes and saves them. The runtime's write
// marks the resource changed, so every connection's explorer shows the new file.
// Source: statewalker-platform apps/files fragments/files/client/transfers.ts. Dropped: progress,
// folders, chunking (a file travels whole as base64), cancel.

import type { ClientRenderer } from "../../src/a2ui/client.ts";
import { FileContent } from "../files/api.ts";
import { FILE_TRANSFER, type FileTransferProps } from "./api.ts";

const toBase64 = async (file: Blob) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    FILE_TRANSFER,
    (
      { folder, selected, uploadLabel, filesLabel, downloadLabel }: FileTransferProps,
      { runtime },
    ) => {
      const box = document.createElement("div");
      // Tailwind classes on the page's tokens: shadcn's outline button and file input.
      box.className = "flex w-full flex-wrap items-center gap-2 text-sm";
      const input = Object.assign(document.createElement("input"), {
        type: "file",
        multiple: true,
        className:
          "min-w-0 max-w-full flex-1 text-xs text-muted-foreground file:mr-2 file:h-8 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:text-sm file:font-medium file:text-foreground hover:file:bg-accent",
      });
      input.setAttribute("aria-label", filesLabel || "Upload files");
      input.onchange = async () => {
        for (const file of input.files ?? [])
          await runtime("call", `${folder}/${file.name}`, FileContent.id, "writeBase64", [
            await toBase64(file),
          ]);
        input.value = "";
      };
      const download = Object.assign(document.createElement("button"), {
        type: "button",
        textContent: downloadLabel || "Download",
        disabled: !selected,
        className:
          "inline-flex h-8 items-center rounded-md border bg-background px-3 text-sm font-medium shadow-xs hover:bg-accent disabled:pointer-events-none disabled:opacity-50",
      });
      download.onclick = async () => {
        const base64 = (await runtime("call", selected, FileContent.id, "base64")) as string;
        const bytes = Uint8Array.from(atob(base64 ?? ""), (c) => c.charCodeAt(0));
        const a = Object.assign(document.createElement("a"), {
          href: URL.createObjectURL(new Blob([bytes])),
          download: selected.split("/").pop() ?? "file",
        });
        a.click();
        URL.revokeObjectURL(a.href);
      };
      box.append(
        Object.assign(document.createElement("span"), {
          textContent: uploadLabel || "Upload",
          className: "text-xs text-muted-foreground",
        }),
        input,
        download,
      );
      return box;
    },
    ["folder", "selected", "uploadLabel", "filesLabel", "downloadLabel"],
  );
}
