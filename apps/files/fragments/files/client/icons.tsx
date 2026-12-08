// File icons by type (lucide), as the explorer, the properties view and the tests (data-icon) see them.
import {
  ChevronRight,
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
} from "lucide-react";
import type { EntryInfo } from "./model.js";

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
