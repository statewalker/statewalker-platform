// The File Properties view (right zone): an A2UI surface of basic components (Column, Row, Card,
// Text, Button) bound to the data model's `/file`, which the view updates as the explorer's
// selection moves or the files change. Its buttons are surface actions, sent to this view (the
// surface's sender), which runs the files commands for them.
import { commands } from "@statewalker/client.core";
import { type A2ui, installedA2ui, type SurfaceAction } from "@statewalker/system.a2ui";
import { A2uiSurface, createRegistry } from "@statewalker/system.a2ui/client";
import { useEffect, useMemo, useState } from "react";
import { choicesFor, describe, isText, report } from "./commands.js";
import { useA2ui } from "./explorer.js";
import { FILES, fileTypes, mountTitle, onChange, stat, storage } from "./files.js";
import { locale, onLanguage, sizeUnits, t, tp } from "./i18n.js";
import { formatSize, type MountInfo, mimeTypeOf, mountOf } from "./model.js";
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

const none = (): FileProperties => ({
  uri: "",
  name: t("properties.nothing", {}, "Nothing selected"),
  kind: "",
  size: "",
  modified: "",
  type: "",
  editor: "",
  storage: "",
});

/** The surface's own texts, in the interface language (bound under `/labels`). */
function labels(): Record<string, string> {
  return {
    kind: t("properties.kind", {}, "Kind"),
    size: t("properties.size", {}, "Size"),
    modified: t("properties.modified", {}, "Modified"),
    type: t("properties.type", {}, "MIME type"),
    editor: t("properties.editor", {}, "Opens in"),
    storage: t("properties.storage", {}, "Storage"),
    open: t("properties.open", {}, "Open"),
    copyPath: t("properties.copy-path", {}, "Copy Path"),
    reveal: t("properties.reveal", {}, "Reveal in Explorer"),
  };
}

/** What keeps a mount, as File Properties shows it: `OPFS`, `memory`, or a contributed backend. */
export function backendLabel(backend: string): string {
  if (backend === "opfs") return "OPFS";
  if (backend === "memory") return t("storage.memory", {}, "memory");
  return backend.length <= 3 ? backend.toUpperCase() : backend;
}

/** A mount's line in File Properties: its title, its backend, and why it is unavailable. */
function storageOf(mount: MountInfo): string {
  const line = `${mountTitle(mount)} (${backendLabel(mount.backend)})`;
  if (mount.status === "ready") return line;
  return t(
    "properties.unavailable",
    { storage: line, reason: mount.reason || t("mount.unavailable", {}, "Unavailable") },
    "{storage}: {reason}",
  );
}

async function propertiesOf(uri: string | undefined): Promise<FileProperties> {
  if (!uri) return none();
  const entry = await stat(uri).catch(() => undefined);
  if (!entry) return { ...none(), name: t("properties.gone", {}, "Gone"), uri };
  const { mounts } = await storage();
  const mount = mounts.find((m) => m.id === mountOf(uri));
  const mimeType =
    entry.mimeType ?? (entry.kind === "file" ? mimeTypeOf(entry.name, fileTypes()) : "");
  const editor =
    entry.kind === "file"
      ? (choicesFor({ name: entry.name, mimeType })[0]?.title ??
        t("properties.no-editor", {}, "none"))
      : "";
  return {
    uri: entry.uri,
    name: entry.name,
    kind:
      entry.kind === "directory"
        ? t("properties.kind.folder", {}, "Folder")
        : isText(entry)
          ? t("properties.kind.text", {}, "Text file")
          : t("properties.kind.binary", {}, "Binary file"),
    size:
      entry.kind === "file"
        ? tp(
            "properties.bytes",
            entry.size,
            { one: "{size} ({count} byte)", other: "{size} ({count} bytes)" },
            { size: formatSize(entry.size, locale(), sizeUnits()) },
          )
        : "",
    modified: entry.mtime
      ? new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "medium" }).format(
          new Date(entry.mtime),
        )
      : "",
    type: mimeType,
    editor,
    storage: mount ? storageOf(mount) : "",
  };
}

const row = (id: string, path: string) => [
  { id, component: "Row", children: [`${id}_label`, `${id}_value`], align: "start" },
  { id: `${id}_label`, component: "Text", text: { "@path": `/labels/${id}` }, variant: "caption" },
  { id: `${id}_value`, component: "Text", text: { "@path": `/file/${path}` } },
];

const button = (id: string, name: string) => [
  { id, component: "Button", child: `${id}_label`, action: { event: { name, context: {} } } },
  { id: `${id}_label`, component: "Text", text: { "@path": `/labels/${id}` } },
];

function propertiesSurface(a2ui: A2ui, file: FileProperties) {
  return {
    version: "1.0",
    createSurface: {
      surfaceId: PROPERTIES_SURFACE,
      catalogId: a2ui.catalogId,
      components: [
        { id: "root", component: "Column", children: ["title", "uri", "card", "actions"] },
        { id: "title", component: "Text", text: { "@path": "/file/name" } },
        { id: "uri", component: "Text", text: { "@path": "/file/uri" }, variant: "caption" },
        { id: "card", component: "Card", child: "rows" },
        {
          id: "rows",
          component: "Column",
          children: ["kind", "size", "modified", "type", "editor", "storage"],
        },
        ...row("kind", "kind"),
        ...row("size", "size"),
        ...row("modified", "modified"),
        ...row("type", "type"),
        ...row("editor", "editor"),
        ...row("storage", "storage"),
        { id: "actions", component: "Row", children: ["open", "copyPath", "reveal"] },
        ...button("open", "open"),
        ...button("copyPath", "copy-path"),
        ...button("reveal", "reveal"),
      ],
      dataModel: { file, labels: labels() },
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
    report(t("failed.action", { action: action.name }, "{action} failed"), error);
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
      for (const [path, value] of [
        ["/file", file],
        ["/labels", labels()],
      ] as const)
        await a2ui.process(
          { version: "1.0", updateDataModel: { surfaceId: PROPERTIES_SURFACE, path, value } },
          { origin: "user" },
        );
    };
    void (async () => {
      if (!a2ui.surface(PROPERTIES_SURFACE)) {
        await a2ui.ready();
        const file = await propertiesOf(explorerState().selected);
        const { errors } = await a2ui.process(propertiesSurface(a2ui, file), {
          origin: "user",
          title: t("views.properties.title", {}, "File Properties"),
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
    // Another interface language: the labels and the values in it.
    const stopLanguage = onLanguage(() => void update());
    return () => {
      live = false;
      stopSelection();
      stopChanges();
      stopLanguage();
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
