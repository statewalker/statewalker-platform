// PROTOTYPE: the few icons the page draws, as inline SVG. COPIED paths from Lucide
// (https://lucide.dev, ISC license, NOTES.md §14): folder, folder-open, file, file-text, image,
// cloud, database, hard-drive, chevron-right, chevron-down, circle-alert, x, arrow-up, check, info,
// search, rotate-ccw.

import type { ReactNode } from "react";
import { cn } from "./utils.ts";

const FILE = [
  <path key="a" d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />,
  <path key="b" d="M14 2v4a2 2 0 0 0 2 2h4" />,
];

const PATHS: Record<string, ReactNode> = {
  folder: (
    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
  ),
  "folder-open": (
    <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
  ),
  file: FILE,
  "file-text": [
    ...FILE,
    <path key="c" d="M10 9H8" />,
    <path key="d" d="M16 13H8" />,
    <path key="e" d="M16 17H8" />,
  ],
  image: [
    <rect key="a" width="18" height="18" x="3" y="3" rx="2" ry="2" />,
    <circle key="b" cx="9" cy="9" r="2" />,
    <path key="c" d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />,
  ],
  cloud: <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />,
  database: [
    <ellipse key="a" cx="12" cy="5" rx="9" ry="3" />,
    <path key="b" d="M3 5V19A9 3 0 0 0 21 19V5" />,
    <path key="c" d="M3 12A9 3 0 0 0 21 12" />,
  ],
  "hard-drive": [
    <line key="a" x1="22" x2="2" y1="12" y2="12" />,
    <path
      key="b"
      d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"
    />,
    <line key="c" x1="6" x2="6.01" y1="16" y2="16" />,
  ],
  "chevron-right": <path d="m9 18 6-6-6-6" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  alert: [
    <circle key="a" cx="12" cy="12" r="10" />,
    <line key="b" x1="12" x2="12" y1="8" y2="12" />,
    <line key="c" x1="12" x2="12.01" y1="16" y2="16" />,
  ],
  x: [<path key="a" d="M18 6 6 18" />, <path key="b" d="m6 6 12 12" />],
  search: [<circle key="a" cx="11" cy="11" r="8" />, <path key="b" d="m21 21-4.3-4.3" />],
  "rotate-ccw": [
    <path key="a" d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />,
    <path key="b" d="M3 3v5h5" />,
  ],
  "arrow-up": [<path key="a" d="m5 12 7-7 7 7" />, <path key="b" d="M12 19V5" />],
  check: <path d="M20 6 9 17l-5-5" />,
  info: [
    <circle key="a" cx="12" cy="12" r="10" />,
    <path key="b" d="M12 16v-4" />,
    <path key="c" d="M12 8h.01" />,
  ],
};

/** An icon by name, or a fragment's asset by its URL ("fragments/<id>/assets/x.svg"): drawn as a
 * mask in the text's colour, as the named ones are. */
export function Icon({ name, className }: { name: string; className?: string }) {
  if (name.includes("/"))
    return (
      <span
        aria-hidden="true"
        className={cn("inline-block size-4 shrink-0 bg-current", className)}
        // relative to the page's modules, as a fragment's client half is (this runs as build/app.js)
        style={{ mask: `url("${new URL(name, import.meta.url)}") center / contain no-repeat` }}
      />
    );
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4 shrink-0", className)}
      aria-hidden
    >
      {PATHS[name] ?? PATHS.file}
    </svg>
  );
}
