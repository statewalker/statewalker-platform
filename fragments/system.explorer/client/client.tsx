// The explorer's client half (statewalker/statewalker-root#836: its views leave the platform's
// page): the React components that draw its view objects in the page's registry (FilesTree,
// FilePanel, MountsTable), where the page places its surfaces (zones, widths, the home view) and
// what their tabs say where a view type's title and icon cannot (a title per id or per model,
// a short title, an icon other than the type's; statewalker/statewalker-root#1007), the menu
// items only a page runs (mount a folder the person picks or a directory of this browser's
// storage, grant access again), and opening the explorer once the page runs.

import { folderHandles } from "@statewalker/core.host.browser";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { openPicker } from "@statewalker/core.shell.browser";
import { pageStorages, run } from "@statewalker/core.shell.browser/connection";
import { EXPLORER_VIEW, isExplorerId, MOUNTS_VIEW, PROPERTIES_VIEW, Refresh } from "../src/api.js";
import { readsContent } from "./content.js";
import { FileDetails } from "./file-info.js";
import { filePicker } from "./file-picker.js";
import { FilePanel, FilesTree, MountsTable } from "./files-components.js";
import { mountBrowserStorage, mountLocalFolder } from "./page-storages.js";

type Grantable = FileSystemDirectoryHandle & {
  requestPermission(o: { mode: string }): Promise<string>;
};

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("FilesTree", FilesTree);
  renderer.component?.("FilePanel", FilePanel);
  renderer.component?.("FileDetails", FileDetails);
  renderer.component?.("MountsTable", MountsTable);

  renderer.surface?.({
    match: EXPLORER_VIEW,
    title: ["panel.explorer", "Explorer"],
    shortTitle: ["stack.files", "Files"],
    icon: "files",
    zone: "side",
    width: 340,
    home: true,
  });
  renderer.surface?.({
    match: isExplorerId,
    // its title names its folder, once its model arrives
    title: (id, model, t) =>
      String(
        (model as { labels?: { title?: string } } | undefined)?.labels?.title ??
          t("panel.explorerN", "Explorer {n}", { n: Number(id.slice(9)) }),
      ),
    icon: "folder-tree",
    zone: "side",
  });
  renderer.surface?.({
    match: PROPERTIES_VIEW,
    title: ["panel.properties", "Properties"],
    icon: "info",
    zone: "aside",
    width: 300,
  });
  // its icon is its view type's; only where it goes is the page's to know
  renderer.surface?.({ match: MOUNTS_VIEW, zone: "settings" });
  renderer.surface?.({
    match: (id) => /^panel-\d+$/.test(id),
    title: (id, _model, t) => t("panel.files", "Panel {n}", { n: Number(id.slice(6)) }),
    icon: "columns-2",
  });

  renderer.pageItems?.("file", [
    {
      label: ["menu.openFile", "Open File…"],
      icon: "file-input",
      key: "Ctrl+O",
      group: "open",
      order: -1,
      run: () => openPicker(filePicker),
    },
    {
      label: ["menu.mountLocal", "Mount a Local Folder…"],
      icon: "laptop",
      group: "open.storage",
      available: () => !!pageStorages.local,
      run: () => mountLocalFolder(),
    },
    {
      label: ["menu.mountBrowser", "Mount Browser Storage"],
      icon: "app-window",
      group: "open.storage",
      available: () => !!pageStorages.opfs,
      run: () => mountBrowserStorage(),
    },
    {
      label: ["menu.grantAgain", "Grant Folder Access Again"],
      group: "open.storage",
      order: 2,
      available: () => !!pageStorages.local,
      async run() {
        for (const key of await folderHandles.keys())
          await ((await folderHandles.get(key)) as Grantable).requestPermission({
            mode: "readwrite",
          });
        await run(Refresh, {});
      },
    },
  ]);
}

export function start(context: ClientContext): void {
  readsContent(context.content.read);
}
