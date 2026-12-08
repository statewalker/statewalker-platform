// The File Properties view (right zone): @statewalker/files.view.react's FileProperties for the
// explorer's selection, shown again as the selection moves, the files change or the interface
// language does. Its buttons run the files commands on the entry shown.
import { commands, type ViewPanel } from "@statewalker/client.core";
import { formatSize, type MountInfo, mimeTypeOf, mountOf } from "@statewalker/files.core";
import { FileProperties, type FilePropertiesInfo } from "@statewalker/files.view.react";
import { useEffect, useState } from "react";
import { choicesFor, describe, isText, report } from "./commands.js";
import { FILES, fileTypes, mountTitle, onChange, stat, storage } from "./files.js";
import { locale, onLanguage, sizeUnits, t, tp } from "./i18n.js";
import { explorerState, observeExplorer } from "./state.js";

const none = (): FilePropertiesInfo => ({
  uri: "",
  name: t("properties.nothing", {}, "Nothing selected"),
  kind: "",
  size: "",
  modified: "",
  type: "",
  editor: "",
  storage: "",
});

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

async function propertiesOf(uri: string | undefined): Promise<FilePropertiesInfo> {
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

/** The buttons: the files commands, on the entry shown. */
function run(action: "open" | "copy-path" | "reveal"): void {
  const uri = explorerState().selected;
  if (!uri) return;
  commands.call(`${FILES}/${action}`, { uri }).catch((error: unknown) => {
    report(t("failed.action", { action }, "{action} failed"), error);
    console.warn("[files]", describe(error));
  });
}

export function PropertiesView(_: { panel?: ViewPanel }) {
  const [file, setFile] = useState<FilePropertiesInfo>();
  const [error, setError] = useState<string>();
  // The labels are read in the interface language at each render: rendered again when it changes.
  const [, setLanguage] = useState(locale);

  useEffect(() => {
    let live = true;
    let shown: string | undefined;
    const update = () => {
      void propertiesOf(explorerState().selected).then(
        (next) => live && setFile(next),
        (e: unknown) => live && setError(describe(e)),
      );
    };
    update();
    const stopSelection = observeExplorer((s) => {
      if (s.selected === shown) return;
      shown = s.selected;
      update();
    });
    const stopChanges = onChange(() => update());
    // Another interface language: the labels and the values in it.
    const stopLanguage = onLanguage((next) => {
      setLanguage(next);
      update();
    });
    return () => {
      live = false;
      stopSelection();
      stopChanges();
      stopLanguage();
    };
  }, []);

  return (
    <div data-testid="files-properties" className="files-properties h-full overflow-auto p-3">
      {error && (
        <div role="alert" className="text-sm text-destructive">
          {error}
        </div>
      )}
      {file ? (
        <FileProperties
          file={file}
          label={t}
          onOpen={() => run("open")}
          onCopyPath={() => run("copy-path")}
          onReveal={() => run("reveal")}
        />
      ) : null}
    </div>
  );
}
