import type { Extension } from "@statewalker/kernel-legacy.core";
import type { TextOf } from "./l10n.js";
import { fillText } from "./requests.js";
import { evaluateWhen, type WhenContext } from "./when.js";

/** The inline texts alone. */
const inlineText: TextOf = (_namespace, _key, fallback, params) => fillText(fallback, params);

/** One item of the status bar. */
export interface StatusItem {
  /** Its identity, `<fragment-id>/<id>`. */
  readonly id: string;
  readonly fragment: string;
  readonly text: string;
  /** A lucide icon's name (kebab case) shown before the text. */
  readonly icon?: string;
  readonly tooltip?: string;
  readonly alignment: "left" | "right";
  readonly order: number;
  /** The command a click runs, while it is on the bus. */
  readonly command?: string;
}

/** One entry of the activity bar: it opens a view, runs a command, or opens a menu. */
export interface ActivityItem {
  /** Its identity, `<fragment-id>/<id>`. */
  readonly id: string;
  readonly fragment: string;
  readonly title: string;
  /** A lucide icon's name (kebab case); the title's first letter without one. */
  readonly icon?: string;
  readonly order: number;
  /** `bottom`: in the group at the bar's foot (Theia's Manage gear); at the top otherwise. */
  readonly position?: "top" | "bottom";
  readonly view?: string;
  readonly command?: string;
  /** The menu it opens (a `menus` menu id). */
  readonly menu?: string;
}

interface StatusData {
  readonly id: string;
  readonly text: string;
  readonly icon?: string;
  readonly tooltip?: string;
  readonly alignment?: "left" | "right";
  readonly order?: number;
  readonly command?: string;
  readonly when?: string;
}

interface ActivityData {
  readonly id: string;
  readonly title: string;
  readonly icon?: string;
  readonly order?: number;
  readonly position?: "top" | "bottom";
  readonly view?: string;
  readonly command?: string;
  readonly menu?: string;
}

/** The `{key}` placeholders of a text. */
const placeholders = (text: string) => [...text.matchAll(/\{([\w.-]+)\}/g)].map((m) => m[1] ?? "");

/**
 * The status bar: items whose `when` holds, left then right, each by order. An item's `{key}`
 * placeholders are filled from `context` (the active panel's keys), a missing one left empty;
 * an item none of whose placeholders `context` has is left out.
 */
export function buildStatusbar(
  extensions: readonly Extension[],
  hasCommand: (id: string) => boolean,
  context: WhenContext,
  text: TextOf = inlineText,
): StatusItem[] {
  const items: StatusItem[] = [];
  for (const extension of extensions) {
    const data = extension.data as StatusData;
    if (!evaluateWhen(data.when, context)) continue;
    const keys = placeholders(data.text);
    if (keys.length > 0 && keys.every((k) => context[k] === undefined)) continue;
    const params = Object.fromEntries(keys.map((k) => [k, context[k] ?? ""]));
    items.push({
      id: `${extension.contributor}/${data.id}`,
      fragment: extension.contributor,
      text: text(extension.contributor, `statusbar.${data.id}.text`, data.text, params),
      ...(data.icon !== undefined ? { icon: data.icon } : {}),
      ...(data.tooltip !== undefined
        ? { tooltip: text(extension.contributor, `statusbar.${data.id}.tooltip`, data.tooltip) }
        : {}),
      alignment: data.alignment ?? "left",
      order: data.order ?? 0,
      ...(data.command !== undefined && hasCommand(data.command) ? { command: data.command } : {}),
    });
  }
  const side = (item: StatusItem) => (item.alignment === "left" ? 0 : 1);
  return items.sort((a, b) => side(a) - side(b) || a.order - b.order);
}

/**
 * The activity bar: entries whose view or command is live, or whose menu has entries, by order
 * then title.
 */
export function buildActivitybar(
  extensions: readonly Extension[],
  hasView: (id: string) => boolean,
  hasCommand: (id: string) => boolean,
  text: TextOf = inlineText,
  locale?: string,
  hasMenu: (id: string) => boolean = () => false,
): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const extension of extensions) {
    const data = extension.data as ActivityData;
    const live =
      data.view !== undefined
        ? hasView(data.view)
        : data.menu !== undefined
          ? hasMenu(data.menu)
          : hasCommand(data.command ?? "");
    if (!live) continue;
    items.push({
      id: `${extension.contributor}/${data.id}`,
      fragment: extension.contributor,
      title: text(extension.contributor, `activitybar.${data.id}.title`, data.title),
      ...(data.icon !== undefined ? { icon: data.icon } : {}),
      order: data.order ?? 0,
      ...(data.position !== undefined ? { position: data.position } : {}),
      ...(data.view !== undefined
        ? { view: data.view }
        : data.menu !== undefined
          ? { menu: data.menu }
          : { command: data.command }),
    });
  }
  return items.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, locale));
}
