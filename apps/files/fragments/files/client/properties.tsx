// The File Properties view (right zone): an A2UI surface of basic components (Column, Row, Card,
// Text, Button) bound to the data model's `/file`, which the view updates as the explorer's
// selection moves or the files change. Its buttons are surface actions, sent to this view (the
// surface's sender), which runs the files commands for them.
import { commands } from "@statewalker/client.core";
import { type A2ui, installedA2ui, type SurfaceAction } from "@statewalker/system.a2ui";
import { A2uiSurface, createRegistry } from "@statewalker/system.a2ui/client";
import { useEffect, useMemo, useState } from "react";
import { describe, isText, report } from "./commands.js";
import { useA2ui } from "./explorer.js";
import { editors, FILES, fileTypes, onChange, stat, storage } from "./files.js";
import { editorsFor, formatSize, mimeTypeOf, mountOf } from "./model.js";
import type { ViewPanel } from "./panel.js";
import { explorerState, observeExplorer } from "./state.js";

export const PROPERTIES_SURFACE = `${FILES}/properties`;

/** What the surface shows of the selected entry (all text). */
export interface FileProperties {
  readonly uri: string;
  readonly name: string;
  readonly kind: string;
  readonly size: string;
  readonly modified: string;
  readonly type: string;
  readonly editor: string;
  readonly storage: string;
}

const NONE: FileProperties = {
  uri: "",
  name: "Nothing selected",
  kind: "",
  size: "",
  modified: "",
  type: "",
  editor: "",
  storage: "",
};

async function propertiesOf(uri: string | undefined): Promise<FileProperties> {
  if (!uri) return NONE;
  const entry = await stat(uri);
  if (!entry) return { ...NONE, name: "Gone", uri };
  const { mounts } = await storage();
  const mount = mounts.find((m) => m.id === mountOf(uri));
  const mimeType =
    entry.mimeType ?? (entry.kind === "file" ? mimeTypeOf(entry.name, fileTypes()) : "");
  const editor =
    entry.kind === "file" ? (editorsFor(editors(), mimeType, entry.name)[0]?.title ?? "none") : "";
  return {
    uri: entry.uri,
    name: entry.name,
    kind: entry.kind === "directory" ? "Folder" : isText(entry) ? "Text file" : "Binary file",
    size: entry.kind === "file" ? `${formatSize(entry.size)} (${entry.size} bytes)` : "",
    modified: entry.mtime ? new Date(entry.mtime).toLocaleString() : "",
    type: mimeType,
    editor,
    storage: mount ? `${mount.title} (${mount.backend === "opfs" ? "OPFS" : "memory"})` : "",
  };
}

const row = (id: string, label: string, path: string) => [
  { id, component: "Row", children: [`${id}_label`, `${id}_value`], align: "start" },
  { id: `${id}_label`, component: "Text", text: label, variant: "caption" },
  { id: `${id}_value`, component: "Text", text: { "@path": `/file/${path}` } },
];

const button = (id: string, text: string, name: string) => [
  { id, component: "Button", child: `${id}_label`, action: { event: { name, context: {} } } },
  { id: `${id}_label`, component: "Text", text },
];

function propertiesSurface(a2ui: A2ui, file: FileProperties) {
  return {
    version: "1.0",
    createSurface: {
      surfaceId: PROPERTIES_SURFACE,
      catalogId: a2ui.catalogId,
      components: [
        { id: "root", component: "Column", children: ["title", "uri", "card", "actions"] },
        { id: "title", component: "Text", text: { "@path": "/file/name" }, variant: "h3" },
        { id: "uri", component: "Text", text: { "@path": "/file/uri" }, variant: "caption" },
        { id: "card", component: "Card", child: "rows" },
        {
          id: "rows",
          component: "Column",
          children: ["kind", "size", "modified", "type", "editor", "storage"],
        },
        ...row("kind", "Kind", "kind"),
        ...row("size", "Size", "size"),
        ...row("modified", "Modified", "modified"),
        ...row("type", "MIME type", "type"),
        ...row("editor", "Opens in", "editor"),
        ...row("storage", "Storage", "storage"),
        { id: "actions", component: "Row", children: ["open", "copy-path", "reveal"] },
        ...button("open", "Open", "open"),
        ...button("copy-path", "Copy Path", "copy-path"),
        ...button("reveal", "Reveal in Explorer", "reveal"),
      ],
      dataModel: { file },
    },
  };
}

/** The surface's buttons: the files commands, on the entry shown. */
function onAction(action: SurfaceAction): void {
  const uri = explorerState().selected;
  if (!uri) return;
  const run: Record<string, () => Promise<unknown>> = {
    open: () => commands.call(`${FILES}/open`, { uri }),
    "copy-path": () => commands.call(`${FILES}/copy-path`, { uri }),
    reveal: () => commands.call(`${FILES}/reveal`, { uri }),
  };
  run[action.name]?.().catch((error: unknown) => {
    report(`${action.name} failed`, error);
    console.warn("[files]", describe(error));
  });
}

export function PropertiesView(_: { panel?: ViewPanel }) {
  const a2ui = installedA2ui();
  const state = useA2ui(a2ui);
  const registry = useMemo(() => createRegistry(state.components), [state.components]);
  const [error, setError] = useState<string>();
  const surface = state.surfaces.some((s) => s.id === PROPERTIES_SURFACE)
    ? a2ui.surface(PROPERTIES_SURFACE)
    : undefined;

  useEffect(() => {
    let live = true;
    let shown: string | undefined;
    const update = async () => {
      const file = await propertiesOf(explorerState().selected);
      if (!live) return;
      if (!a2ui.surface(PROPERTIES_SURFACE)) return;
      await a2ui.process(
        {
          version: "1.0",
          updateDataModel: { surfaceId: PROPERTIES_SURFACE, path: "/file", value: file },
        },
        { origin: "user" },
      );
    };
    void (async () => {
      if (!a2ui.surface(PROPERTIES_SURFACE)) {
        await a2ui.ready();
        const file = await propertiesOf(explorerState().selected);
        const { errors } = await a2ui.process(propertiesSurface(a2ui, file), {
          origin: "user",
          title: "File Properties",
          onAction,
        });
        if (errors.length > 0 && live) setError(JSON.stringify(errors));
      }
      await update();
    })().catch((e: unknown) => live && setError(describe(e)));
    const stopSelection = observeExplorer((s) => {
      if (s.selected === shown) return;
      shown = s.selected;
      void update();
    });
    const stopChanges = onChange(() => void update());
    return () => {
      live = false;
      stopSelection();
      stopChanges();
    };
  }, [a2ui]);

  return (
    <div data-testid="files-properties" className="files-properties h-full overflow-auto p-3">
      {error && (
        <div role="alert" className="text-sm text-destructive">
          {error}
        </div>
      )}
      {surface ? <A2uiSurface surface={surface} registry={registry} /> : null}
    </div>
  );
}
