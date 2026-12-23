// Icons by name: Lucide's (lucide-react, ISC), coloured per file type as apps/files draws them
// (files.view.react's icons). A runtime sends names ("file-code", "cloud"), never markup: an
// unknown name draws a plain file. A name with a "/" is a fragment's asset (an SVG drawn as a mask
// in the text's colour, so it follows the theme like the named ones), relative to `setAssetBase`.
// From the platform prototype (statewalker/statewalker-root#759, S3).

import {
  AlertCircle,
  AppWindow,
  ArrowUp,
  ArrowUpNarrowWide,
  Bell,
  Bold,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  CircleX,
  ClipboardPaste,
  Cloud,
  Code,
  Columns2,
  Copy,
  CopyPlus,
  Crosshair,
  Database,
  Download,
  Ellipsis,
  Eye,
  File,
  FileCode,
  FileImage,
  FileInput,
  FileJson,
  FilePen,
  FilePlus,
  Files,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  Globe,
  HardDrive,
  History,
  Info,
  Italic,
  Laptop,
  Library,
  Link,
  List,
  ListTree,
  Lock,
  type LucideIcon,
  MessagesSquare,
  Moon,
  NotebookPen,
  OctagonX,
  Palette,
  Pencil,
  Play,
  Quote,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Send,
  Server,
  Settings,
  Share2,
  ShieldCheck,
  Square,
  SquareSplitHorizontal,
  Trash2,
  Undo2,
  Unplug,
  Upload,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { cn } from "../cn.js";

const ICONS: Record<string, LucideIcon> = {
  // entries
  folder: Folder,
  "folder-open": FolderOpen,
  file: File,
  "file-text": FileText,
  "file-type": FileType,
  "file-code": FileCode,
  "file-json": FileJson,
  "file-image": FileImage,
  image: FileImage,
  "file-pdf": FileText,
  // storages
  cloud: Cloud,
  database: Database,
  "hard-drive": HardDrive,
  server: Server,
  laptop: Laptop,
  "app-window": AppWindow,
  // chrome
  alert: AlertCircle,
  "arrow-up": ArrowUp,
  "arrow-up-narrow-wide": ArrowUpNarrowWide,
  bell: Bell,
  "undo-2": Undo2,
  "redo-2": Redo2,
  italic: Italic,
  code: Code,
  bold: Bold,
  "book-open": BookOpen,
  bot: Bot,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-right": ChevronRight,
  "chevrons-down-up": ChevronsDownUp,
  "circle-x": CircleX,
  "clipboard-paste": ClipboardPaste,
  "columns-2": Columns2,
  copy: Copy,
  download: Download,
  ellipsis: Ellipsis,
  list: List,
  "list-tree": ListTree,
  "copy-plus": CopyPlus,
  crosshair: Crosshair,
  eye: Eye,
  "file-input": FileInput,
  "file-pen": FilePen,
  "file-plus": FilePlus,
  files: Files,
  "folder-plus": FolderPlus,
  "folder-tree": FolderTree,
  "git-branch": GitBranch,
  globe: Globe,
  history: History,
  info: Info,
  library: Library,
  link: Link,
  lock: Lock,
  "messages-square": MessagesSquare,
  moon: Moon,
  "octagon-x": OctagonX,
  palette: Palette,
  play: Play,
  "notebook-pen": NotebookPen,
  pencil: Pencil,
  quote: Quote,
  "refresh-cw": RefreshCw,
  "rotate-ccw": RotateCcw,
  save: Save,
  scissors: Scissors,
  search: Search,
  send: Send,
  settings: Settings,
  "share-2": Share2,
  "shield-check": ShieldCheck,
  split: SquareSplitHorizontal,
  square: Square,
  "trash-2": Trash2,
  unplug: Unplug,
  workflow: Workflow,
  upload: Upload,
  users: Users,
  x: X,
};

/** apps/files' colours: folders amber, Markdown sky, JSON yellow, images fuchsia, code blue. */
const COLORS: Record<string, string> = {
  folder: "text-amber-600 dark:text-amber-500",
  "folder-open": "text-amber-600 dark:text-amber-500",
  "file-type": "text-sky-600 dark:text-sky-400",
  "file-json": "text-yellow-600 dark:text-yellow-500",
  "file-image": "text-fuchsia-600 dark:text-fuchsia-400",
  image: "text-fuchsia-600 dark:text-fuchsia-400",
  "file-code": "text-blue-600 dark:text-blue-400",
  "file-pdf": "text-red-600 dark:text-red-400",
  cloud: "text-primary",
  database: "text-primary",
  "hard-drive": "text-primary",
  server: "text-primary",
  laptop: "text-primary",
  "app-window": "text-primary",
};

/** The icon of a file, by its name (the explorer sends the same names from the runtime). */
export function fileIconName(name: string): string {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "md" || ext === "markdown") return "file-type";
  if (ext === "json") return "file-json";
  if (ext === "pdf") return "file-pdf";
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return "file-image";
  if (/^(ts|tsx|js|jsx|mjs|css|html|htm|xml|sh|py)$/.test(ext)) return "file-code";
  if (/^(txt|csv|log|ya?ml|toml|ini)$/.test(ext)) return "file-text";
  return "file";
}

/** An icon by name (coloured as apps/files colours it, unless `plain`), or a fragment's asset by
 * its URL ("fragments/<id>/assets/x.svg"). */
/** Where the build's files are: asset icons ("fragments/<id>/assets/x.svg") are relative to it.
 * The page's entry sets it (it runs as build/app.js); this module sits in a shared chunk
 * (build/chunks/), so its own URL is not that place. */
let assetBase: URL | string = typeof document === "undefined" ? "" : document.baseURI;
export const setAssetBase = (url: URL) => {
  assetBase = url;
};

/** The icons that point along the text (statewalker-root#914): mirrored under right-to-left. */
const DIRECTIONAL = new Set(["chevron-right", "file-input", "list", "list-tree", "quote", "send"]);

export function Icon({
  name,
  className,
  plain,
}: {
  name: string;
  className?: string;
  plain?: boolean;
}) {
  if (name.includes("/"))
    return (
      <span
        aria-hidden="true"
        className={cn("inline-block size-4 shrink-0 bg-current", className)}
        style={{ mask: `url("${new URL(name, assetBase)}") center / contain no-repeat` }}
      />
    );
  const Lucide = ICONS[name] ?? File;
  return (
    <Lucide
      data-icon={name}
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        DIRECTIONAL.has(name) && "rtl:-scale-x-100",
        !plain && COLORS[name],
        className,
      )}
    />
  );
}
