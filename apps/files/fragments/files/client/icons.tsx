// File icons by type (lucide), as the explorer, the properties view and the tests (data-icon) see them.

import type { EntryInfo, MountInfo } from "@statewalker/files.core";
import {
  ChevronRight,
  Cloud,
  Database,
  File,
  FileCode,
  FileImage,
  FileJson,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  HardDrive,
  MemoryStick,
  Server,
} from "lucide-react";

/** The icon's name for an entry (lucide's, kebab case). */
export function iconName(entry: Pick<EntryInfo, "kind" | "mimeType">, open = false): string {
  if (entry.kind === "directory") return open ? "folder-open" : "folder";
  const mime = entry.mimeType ?? "";
  if (mime === "text/markdown") return "file-type";
  if (mime === "application/json") return "file-json";
  if (mime.startsWith("image/")) return "file-image";
  if (/(typescript|javascript|css|html)/.test(mime)) return "file-code";
  if (mime.startsWith("text/")) return "file-text";
  return "file";
}

const ICONS = {
  folder: Folder,
  "folder-open": FolderOpen,
  "file-type": FileType,
  "file-json": FileJson,
  "file-image": FileImage,
  "file-code": FileCode,
  "file-text": FileText,
  file: File,
  "hard-drive": HardDrive,
  "memory-stick": MemoryStick,
  cloud: Cloud,
  database: Database,
  server: Server,
} as const;

const COLORS: Record<string, string> = {
  folder: "text-amber-600",
  "folder-open": "text-amber-600",
  "file-type": "text-sky-600",
  "file-json": "text-yellow-600",
  "file-image": "text-fuchsia-600",
  "file-code": "text-blue-600",
  "file-text": "text-muted-foreground",
  file: "text-muted-foreground",
  "hard-drive": "text-primary",
  "memory-stick": "text-primary",
  cloud: "text-primary",
  database: "text-primary",
  server: "text-primary",
};

export function EntryIcon({ name }: { name: string }) {
  const Icon = ICONS[name as keyof typeof ICONS] ?? File;
  return <Icon data-icon={name} aria-hidden className={`size-4 shrink-0 ${COLORS[name] ?? ""}`} />;
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden
      className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
    />
  );
}

/** A mount root's icon: its own (a contributed mount's), else by what keeps it. */
export function mountIconName(mount: Pick<MountInfo, "icon" | "backend"> | undefined): string {
  if (mount?.icon && mount.icon in ICONS) return mount.icon;
  return mount?.backend === "memory" ? "memory-stick" : "hard-drive";
}

export function MountIcon({ mount }: { mount: MountInfo | undefined }) {
  return <EntryIcon name={mountIconName(mount)} />;
}
