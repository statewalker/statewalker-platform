import { expect, it } from "vitest";
import { arrange, type Placed, unfolded } from "../../src/shell/menus.js";

const entry = (label: string, group?: string, order?: number): Placed => ({
  label,
  group,
  order,
  onSelect() {},
});
const GROUPS = [
  { id: "new", title: "New", submenu: true, icon: "file-plus" },
  { id: "open", title: "Open" },
  { id: "open.storage", title: "Storage", submenu: true },
  { id: "settings" },
];
/** The menu as text: "--" a line, "# " a title, "> " a submenu's entries. */
const drawn = (list: ReturnType<typeof arrange>): string[] =>
  list.flatMap((e, i) => [
    ...(e.separator && i > 0 ? ["--"] : []),
    ...(e.heading ? [`# ${e.heading}`] : []),
    e.label,
    ...(e.items ? drawn(e.items).map((x) => `> ${x}`) : []),
  ]);

it("puts entries in their groups' order, each under its title, submenus as one entry", () => {
  const list = arrange(
    [
      entry("Settings", "settings"),
      entry("Mount", "open.storage"),
      entry("Panel", "open", 1),
      entry("S3", "open.storage"),
      entry("Note", "new", 1),
      entry("Later", "unknown"),
      entry("Open", "open"),
      entry("File", "new"),
      entry("Alone"),
    ],
    GROUPS,
  );
  expect(drawn(list)).toEqual([
    "Alone",
    "--",
    "New",
    "> File",
    "> Note",
    "--",
    "# Open",
    "Open",
    "Panel",
    "Storage",
    "> Mount",
    "> S3",
    "--",
    "Settings",
    "--",
    "Later",
  ]);
});

it("shows a submenu's only entry in its place, and no title for an empty group", () => {
  expect(drawn(arrange([entry("File", "new"), entry("Settings", "settings")], GROUPS))).toEqual([
    "File",
    "--",
    "Settings",
  ]);
  // the parent has nothing of its own
  expect(drawn(arrange([entry("S3", "open.storage")], GROUPS))).toEqual(["# Open", "S3"]);
});

it("unfolds the submenus where there is no room beside a menu", () => {
  const entries = [entry("File", "new"), entry("Note", "new"), entry("S3", "open.storage")];
  expect(drawn(arrange([...entries, entry("Mount", "open.storage")], unfolded(GROUPS)))).toEqual([
    "# New",
    "File",
    "Note",
    "--",
    "# Open",
    "S3",
    "Mount",
  ]);
});

it("keeps every entry once", () => {
  const all = ["new", "open", "open.storage", "x.y", undefined].flatMap((g) =>
    [1, 2].map((n) => entry(`${g}${n}`, g)),
  );
  const labels = drawn(arrange(all, GROUPS)).map((x) => x.replace(/^(> )+/, ""));
  for (const e of all) expect(labels.filter((l) => l === e.label)).toHaveLength(1);
});
