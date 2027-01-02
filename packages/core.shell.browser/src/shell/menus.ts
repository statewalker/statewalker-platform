// The groups of a menu: which entries sit together, in which order, under which title, and which
// are a submenu. A menu's groups are declared once (`menuGroup`, the workbench's for the menu bar)
// and an entry names its own; an id is a dotted path, as a settings group's ("open.storage" sits
// in "open").

import type { PointMenuEntry } from "@statewalker/core.ui.view-shadcn";

/** A declared group as the runtime gives it: in order, its title translated. */
export interface MenuGroupModel {
  id: string;
  title?: string;
  submenu?: boolean;
  icon?: string;
}

/** An entry before it is placed. */
export type Placed<E extends PointMenuEntry = PointMenuEntry> = E & {
  group?: string;
  /** Lower first within its group; then as given. */
  order?: number;
  /** Other words the list of commands finds it by. */
  words?: readonly string[];
};

/** The groups for a narrow page, which has no room beside a menu: each submenu's entries in the
 * menu itself, under its title. */
export const unfolded = (groups: readonly MenuGroupModel[] = []): MenuGroupModel[] =>
  groups.map(({ submenu: _, ...group }) => group);

/** The id of the group directly in `parent` that holds `group`; "" for an entry of `parent`. */
function within(group: string, parent: string): string {
  if (group === parent) return "";
  const rest = parent ? group.slice(parent.length + 1) : group;
  const first = rest.split(".")[0] ?? "";
  return parent ? `${parent}.${first}` : first;
}

/**
 * `entries` as the menu shows them: those with no group first, then each declared group in order,
 * then the groups nobody declared. A line sets a group apart, under its title if it has
 * one; a submenu group is one entry that opens the others, or its only entry itself.
 */
export function arrange(
  entries: readonly Placed[],
  groups: readonly MenuGroupModel[] = [],
  parent = "",
): PointMenuEntry[] {
  const of = (e: Placed) => within(e.group ?? "", parent);
  const rank = (id: string) => {
    const at = groups.findIndex((g) => g.id === id);
    return id === "" ? -1 : at < 0 ? groups.length : at;
  };
  const ids = [...new Set(entries.map(of))].sort((a, b) => rank(a) - rank(b));
  return ids.flatMap((id): PointMenuEntry[] => {
    const own = entries.filter((e) => of(e) === id);
    if (id === "")
      return [...own]
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map(({ group: _, order: __, ...entry }) => entry);
    const group = groups.find((g) => g.id === id);
    const inner = arrange(own, groups, id);
    const title = group?.title ?? id;
    if (group?.submenu && inner.length > 1)
      return [
        {
          label: title,
          ...(group.icon ? { icon: group.icon } : {}),
          separator: !parent,
          items: inner,
          onSelect() {},
        },
      ];
    return inner.map((entry, i) =>
      i > 0
        ? entry
        : {
            ...entry,
            separator: true,
            ...(group?.title && !group.submenu ? { heading: group.title } : {}),
          },
    );
  });
}

/** An entry of the menu bar as a person goes to it: the titles of its menu, of the submenus on the
 * way, and its own. */
export interface MenuPath {
  command: string;
  path: string[];
}

interface Given {
  title: string;
  items: readonly { command: string; title: string; group?: string; order?: number }[];
  groups?: readonly MenuGroupModel[];
}

/** The ways to the entries of `menus`, the submenus on them as `arrange` shows them. */
export const pathsOf = (menus: readonly Given[]): MenuPath[] =>
  menus.flatMap((menu) => {
    const walk = (entries: readonly PointMenuEntry[], path: string[]): MenuPath[] =>
      entries.flatMap((e) =>
        e.items
          ? walk(e.items, [...path, e.label])
          : [{ command: (e as { command?: string }).command ?? "", path: [...path, e.label] }],
      );
    const entries = menu.items.map(({ command, title, group, order }) => ({
      command,
      label: title,
      onSelect() {},
      ...(group ? { group } : {}),
      ...(order === undefined ? {} : { order }),
    }));
    return walk(arrange(entries, menu.groups), [menu.title]);
  });

let shown: readonly Given[] = [];
/** The page's menu bar tells what it shows. */
export const showsMenus = (menus: readonly Given[]) => {
  shown = menus;
};

/** The ways to the entries of the menu bar, in the interface language, as this page shows them: an
 * application puts its views in submenus of its own (`Application.places`), so that a fragment that
 * tells where its view is can't know them (the help). */
export const menuPaths = (): MenuPath[] => pathsOf(shown);
