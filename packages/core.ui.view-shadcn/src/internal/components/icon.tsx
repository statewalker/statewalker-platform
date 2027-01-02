// Icons by name: Lucide's (lucide-react, ISC), coloured per file type as apps/files draws them
// (files.view.react's icons). A runtime sends names ("file-code", "cloud"), never markup: an
// unknown name draws a plain file. A name with a "/" is a fragment's asset (an SVG drawn as a mask
// in the text's colour, so it follows the theme like the named ones), relative to `setAssetBase`.
// From the platform prototype (statewalker/statewalker-root#759, S3).

import {
  Activity,
  AlertCircle,
  AppWindow,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpNarrowWide,
  Bell,
  Blocks,
  Bold,
  BookMarked,
  BookOpen,
  Bot,
  Box,
  BrickWall,
  CalendarDays,
  Captions,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  Circle,
  CircleHelp,
  CircleX,
  ClipboardPaste,
  Cloud,
  Code,
  CodeXml,
  Columns2,
  Command,
  Copy,
  CopyPlus,
  CornerDownRight,
  Cpu,
  Crosshair,
  Database,
  DoorOpen,
  Download,
  Ellipsis,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileCheck,
  FileCode,
  FileDiff,
  FileImage,
  FileInput,
  FileJson,
  FilePen,
  FilePlus,
  FileSearch,
  FileSpreadsheet,
  Files,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSync,
  FolderTree,
  Gauge,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  GripVertical,
  Group,
  Hammer,
  Hand,
  HardDrive,
  Highlighter,
  History,
  House,
  Image,
  Info,
  Italic,
  Languages,
  Laptop,
  Layers,
  LayoutGrid,
  Library,
  Link,
  List,
  ListChecks,
  ListOrdered,
  ListTodo,
  ListTree,
  Lock,
  MapPin,
  Map as MapSheet,
  MemoryStick,
  Menu,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  Minus,
  Moon,
  MousePointer2,
  MousePointerClick,
  MoveUpRight,
  NotebookPen,
  NotebookText,
  OctagonX,
  Package,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelRightClose,
  Pause,
  Pencil,
  PenTool,
  Pin,
  Play,
  Plug,
  Plus,
  Quote,
  Redo2,
  RedoDot,
  RefreshCw,
  Rocket,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  ScrollText,
  Search,
  Send,
  Server,
  Settings,
  Shapes,
  Share2,
  ShieldCheck,
  Signature,
  Slash,
  SlidersHorizontal,
  Smartphone,
  Square,
  SquareDashed,
  SquarePen,
  SquareSplitHorizontal,
  SquareTerminal,
  Strikethrough,
  SunMoon,
  Table,
  Tag,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  TextCursorInput,
  Trash2,
  Type,
  Underline,
  Undo2,
  Ungroup,
  Unplug,
  Upload,
  UserPlus,
  Users,
  Waypoints,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ComponentType, SVGProps } from "react";
import { cn } from "../cn.js";

/** A document of an office suite: a page with its kind's letter on a filled label, drawn here (no
 * maker's logo), in the grid and strokes of Lucide's icons. `letter` is a path in the label. */
const officeIcon = (letter: string) =>
  function OfficeIcon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...props}
      >
        <path d="M7 5V4a2 2 0 0 1 2-2h7l5 5v13a2 2 0 0 1-2 2H9a2 2 0 0 1-1.7-1" />
        <path d="M15 2v5h6" />
        <rect x="1" y="7" width="14" height="12" rx="2" fill="currentColor" stroke="none" />
        <path d={letter} className="stroke-background" />
      </svg>
    );
  };

const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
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
  "file-word": officeIcon("m4 10 2 6 2-5 2 5 2-6"),
  "file-excel": officeIcon("m5.5 10 5 6m0-6-5 6"),
  "file-slides": officeIcon("M6 16v-6h2.5a2 2 0 0 1 0 4H6"),
  "file-spreadsheet": FileSpreadsheet,
  // storages
  cloud: Cloud,
  database: Database,
  "hard-drive": HardDrive,
  server: Server,
  languages: Languages,
  laptop: Laptop,
  "app-window": AppWindow,
  // chrome
  alert: AlertCircle,
  pin: Pin,
  "arrow-left": ArrowLeft,
  "arrow-left-right": ArrowLeftRight,
  command: Command,
  menu: Menu,
  "panel-left": PanelLeft,
  "panel-right": PanelRight,
  "arrow-right": ArrowRight,
  "arrow-down": ArrowDown,
  "chevron-left": ChevronLeft,
  "corner-down-right": CornerDownRight,
  "external-link": ExternalLink,
  "file-diff": FileDiff,
  "message-square": MessageSquare,
  "square-pen": SquarePen,
  "rotate-cw": RotateCw,
  "square-dashed": SquareDashed,
  "zoom-in": ZoomIn,
  "zoom-out": ZoomOut,
  "arrow-up": ArrowUp,
  "arrow-up-narrow-wide": ArrowUpNarrowWide,
  bell: Bell,
  blocks: Blocks,
  "layout-grid": LayoutGrid,
  house: House,
  "grip-vertical": GripVertical,
  "panel-bottom": PanelBottom,
  "panel-right-close": PanelRightClose,
  "undo-2": Undo2,
  "redo-2": Redo2,
  italic: Italic,
  code: Code,
  "code-xml": CodeXml,
  bold: Bold,
  underline: Underline,
  strikethrough: Strikethrough,
  "list-ordered": ListOrdered,
  "chart-column": ChartColumn,
  table: Table,
  picture: Image,
  "align-left": TextAlignStart,
  "align-center": TextAlignCenter,
  "align-right": TextAlignEnd,
  "align-justify": TextAlignJustify,
  "book-open": BookOpen,
  "scroll-text": ScrollText,
  bot: Bot,
  check: Check,
  "chevron-down": ChevronDown,
  "calendar-days": CalendarDays,
  "chevron-right": ChevronRight,
  "chevrons-down-up": ChevronsDownUp,
  "circle-help": CircleHelp,
  "circle-x": CircleX,
  "clipboard-paste": ClipboardPaste,
  "columns-2": Columns2,
  copy: Copy,
  group: Group,
  ungroup: Ungroup,
  hand: Hand,
  highlighter: Highlighter,
  box: Box,
  "brick-wall": BrickWall,
  "door-open": DoorOpen,
  layers: Layers,
  "move-up-right": MoveUpRight,
  "pen-tool": PenTool,
  download: Download,
  ellipsis: Ellipsis,
  eraser: Eraser,
  list: List,
  "list-checks": ListChecks,
  "list-tree": ListTree,
  "copy-plus": CopyPlus,
  cpu: Cpu,
  crosshair: Crosshair,
  "sliders-horizontal": SlidersHorizontal,
  eye: Eye,
  "git-commit": GitCommitHorizontal,
  "git-merge": GitMerge,
  plus: Plus,
  "eye-off": EyeOff,
  "file-input": FileInput,
  "file-pen": FilePen,
  "file-plus": FilePlus,
  files: Files,
  "folder-plus": FolderPlus,
  "folder-tree": FolderTree,
  "git-branch": GitBranch,
  globe: Globe,
  hammer: Hammer,
  history: History,
  info: Info,
  library: Library,
  link: Link,
  lock: Lock,
  map: MapSheet,
  "map-pin": MapPin,
  "memory-stick": MemoryStick,
  minus: Minus,
  "messages-square": MessagesSquare,
  "mouse-pointer-click": MousePointerClick,
  moon: Moon,
  "octagon-x": OctagonX,
  palette: Palette,
  play: Play,
  pause: Pause,
  "step-over": RedoDot,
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
  smartphone: Smartphone,
  split: SquareSplitHorizontal,
  "mouse-pointer": MousePointer2,
  circle: Circle,
  type: Type,
  slash: Slash,
  shapes: Shapes,
  square: Square,
  "square-terminal": SquareTerminal,
  tag: Tag,
  "trash-2": Trash2,
  unplug: Unplug,
  waypoints: Waypoints,
  workflow: Workflow,
  upload: Upload,
  users: Users,
  activity: Activity,
  "file-check": FileCheck,
  "file-search": FileSearch,
  "folder-sync": FolderSync,
  gauge: Gauge,
  "list-todo": ListTodo,
  "message-circle": MessageCircle,
  package: Package,
  plug: Plug,
  rocket: Rocket,
  captions: Captions,
  signature: Signature,
  "sun-moon": SunMoon,
  "user-plus": UserPlus,
  "book-marked": BookMarked,
  "notebook-text": NotebookText,
  "text-cursor-input": TextCursorInput,
  x: X,
};

/** apps/files' colours: folders amber, Markdown sky, JSON yellow, images fuchsia, code blue;
 * office files as their suites colour them: text blue, sheets green, slides orange. */
const COLORS: Record<string, string> = {
  folder: "text-amber-600 dark:text-amber-500",
  "folder-open": "text-amber-600 dark:text-amber-500",
  "file-type": "text-sky-600 dark:text-sky-400",
  "file-json": "text-yellow-600 dark:text-yellow-500",
  "file-image": "text-fuchsia-600 dark:text-fuchsia-400",
  image: "text-fuchsia-600 dark:text-fuchsia-400",
  "file-code": "text-blue-600 dark:text-blue-400",
  "file-pdf": "text-red-600 dark:text-red-400",
  "file-word": "text-blue-700 dark:text-blue-400",
  "file-excel": "text-green-700 dark:text-green-500",
  "file-slides": "text-orange-600 dark:text-orange-400",
  "file-spreadsheet": "text-green-700 dark:text-green-500",
  cloud: "text-primary",
  database: "text-primary",
  "hard-drive": "text-primary",
  "memory-stick": "text-primary",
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
  if (/^(docx?|docm|dotx?|dotm|odt|ott|rtf)$/.test(ext)) return "file-word";
  if (/^(xlsx?|xlsm|xltx?|xltm|ods|ots)$/.test(ext)) return "file-excel";
  if (/^(pptx?|pptm|potx?|potm|ppsx?|ppsm|odp|otp)$/.test(ext)) return "file-slides";
  if (ext === "csv" || ext === "tsv") return "file-spreadsheet";
  if (/^(png|jpe?g|gif|webp|svg|avif)$/.test(ext)) return "file-image";
  if (/^(ts|tsx|js|jsx|mjs|css|html|htm|xml|sh|py)$/.test(ext)) return "file-code";
  if (/^(txt|log|ya?ml|toml|ini)$/.test(ext)) return "file-text";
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
const DIRECTIONAL = new Set([
  "arrow-left",
  "arrow-right",
  "chevron-left",
  "chevron-right",
  "corner-down-right",
  "file-input",
  "list",
  "list-tree",
  "quote",
  "send",
]);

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
      strokeWidth={1.75}
      className={cn(
        "size-4 shrink-0",
        DIRECTIONAL.has(name) && "rtl:-scale-x-100",
        !plain && COLORS[name],
        className,
      )}
    />
  );
}
