// The FilesTree catalog component's view: @statewalker/files.view.react's FilesTree over the
// fragment's explorer (state.ts), its `roots` prop the mounts' titles. A double click or Enter on a
// file is the component's `open` event (routed by system.a2ui to `org.statewalker.fragment-files/open`),
// entries dragged onto a folder (from the tree or a file panel) are copied or moved there as the
// drop dialog asks (transfers.ts), and a right click describes the item under the pointer on the
// Explorer's panel (`filesItemKind`), so the workbench's `view/context` menu shows its commands.
import type { ViewPanel } from "@statewalker/client.core";
import { FilesTree, type FilesTreeItem } from "@statewalker/files.view.react";
import type { RenderProps } from "@statewalker/system.a2ui";
import { t } from "./i18n.js";
import { usePanel } from "./panel.js";
import { setSelectionSource } from "./selection.js";
import { explorer } from "./state.js";
import { dropEntries } from "./transfers.js";

/** Describe the item on the panel (the menus' `when`, the status bar's selection). */
export function describeItem(panel: ViewPanel | undefined, item: FilesTreeItem | undefined): void {
  panel?.setContext({
    filesItemKind: item?.kind,
    filesUri: item?.uri,
    filesSelection: item
      ? item.kind === "root"
        ? item.name
        : item.uri.replace(/^file:\/\/\//, "")
      : undefined,
  });
}

type TreeProps = RenderProps<{ roots?: { uri: string; name: string }[] }>;

export function FilesTreeView({ props, emit }: TreeProps) {
  const panel = usePanel();
  return (
    <FilesTree
      model={explorer}
      {...(props.roots ? { rootNames: props.roots } : {})}
      label={t}
      onOpen={(uri) => emit("open", { uri })}
      onSelectionChange={(item) => describeItem(panel, item)}
      onContextMenu={(item) => describeItem(panel, item)}
      onDragStart={() => setSelectionSource(undefined)}
      onActivate={() => setSelectionSource(undefined)}
      onDrop={(target, uris, op) => void dropEntries(uris, target, op)}
    />
  );
}

export default FilesTreeView;
