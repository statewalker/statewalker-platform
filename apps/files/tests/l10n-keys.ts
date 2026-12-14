// The texts a fragment of this app shows, by system.l10n key: the keys the workbench and
// system.settings derive from its manifest's contributions (system.workbench's README, "Labels
// and l10n"; system.settings' README, "Labels") with their inline English text, and the keys of
// its `en` bundle (the texts its client code reads through `translator`). Every other bundle of
// the fragment must hold exactly these keys (tests/l10n-bundles.test.ts).
import { readFileSync } from "node:fs";
import { parseJsonc } from "@statewalker/kernel-legacy.core";

export const APP_FRAGMENTS = [
  "files",
  "text-editor",
  "markdown",
  "image-viewer",
  "portable-text",
] as const;

export const LOCALES = ["en", "fr", "de", "ru"] as const;

interface Extension {
  readonly point: string;
  readonly data: Record<string, unknown>;
}

interface Aspect {
  readonly extensions?: readonly Extension[];
}

export interface FragmentTexts {
  readonly id: string;
  /** Keys derived from the contributions, with their inline (English) text. */
  readonly derived: ReadonlyMap<string, string>;
  /** Bundles of the fragment's own namespace, by locale (several bundles of a locale merged). */
  readonly bundles: ReadonlyMap<string, Readonly<Record<string, string>>>;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** The keys a manifest's contributions are translated under, with their inline text. */
export function derivedKeys(aspect: Aspect): Map<string, string> {
  const keys = new Map<string, string>();
  const put = (key: string, text: unknown) => {
    const value = str(text);
    if (value !== undefined && value !== "") keys.set(key, value);
  };
  for (const { point, data } of aspect.extensions ?? []) {
    switch (point) {
      case "views":
        put(`views.${data.id}.title`, data.title);
        break;
      case "activitybar":
        put(`activitybar.${data.id}.title`, data.title);
        break;
      case "statusbar": {
        // A text made only of `{key}` placeholders has nothing to translate.
        const text = str(data.text);
        if (text !== undefined && text.replace(/\{[\w.-]+\}/g, "").trim() !== "")
          put(`statusbar.${data.id}.text`, text);
        put(`statusbar.${data.id}.tooltip`, data.tooltip);
        break;
      }
      case "commands": {
        const operation = data.operation as Record<string, unknown>;
        // The command id alone (the operation's `operationId`), in the fragment's namespace.
        put(`commands.${operation.operationId}.title`, operation.summary);
        put(`commands.${operation.operationId}.description`, operation.description);
        break;
      }
      case "menus":
        if (data.submenu !== undefined) put(`menus.${data.submenu}.title`, data.title);
        else if (data.command !== undefined)
          put(`menus.${data.menu}.${data.command}.title`, data.title);
        break;
      case "dialogs":
      case "notifications": {
        const base = `${point}.${data.id}`;
        put(`${base}.title`, data.title);
        put(`${base}.message`, data.message);
        const input = data.input as Record<string, unknown> | undefined;
        if (input) {
          put(`${base}.input.label`, input.label);
          put(`${base}.input.placeholder`, input.placeholder);
          // A value made only of `{param}` placeholders has nothing to translate.
          const value = str(input.value);
          if (value !== undefined && !/^\{[\w.-]+\}$/.test(value))
            put(`${base}.input.value`, value);
        }
        if (Array.isArray(data.choices))
          for (const choice of data.choices as Record<string, unknown>[]) {
            put(`${base}.choices.${choice.id}.label`, choice.label);
            put(`${base}.choices.${choice.id}.description`, choice.description);
          }
        for (const action of (data.actions as Record<string, unknown>[] | undefined) ?? [])
          put(`${base}.actions.${action.id}`, action.label);
        break;
      }
      case "settings": {
        put("settings.title", data.title);
        put("settings.description", data.description);
        const schema = data.schema as { properties?: Record<string, Record<string, unknown>> };
        for (const [key, property] of Object.entries(schema.properties ?? {})) {
          put(`settings.${key}.title`, property.title);
          put(`settings.${key}.description`, property.description);
        }
        break;
      }
      case "settings-categories":
        put(`settings-categories.${data.id}.title`, data.title);
        put(`settings-categories.${data.id}.description`, data.description);
        break;
      case "org.statewalker.fragment-files/editors":
        // Open With's names, read by the files fragment in the contributor's namespace.
        put(`editors.${data.id}.title`, data.title);
        break;
      case "org.statewalker.fragment-files/file-types":
        put(`file-types.${data.mimeType}.title`, data.title);
        break;
    }
  }
  return keys;
}

/** A fragment's derived keys and bundles, from its `fragment.client.jsonc`. */
export function fragmentTexts(folder: string): FragmentTexts {
  const manifest = parseJsonc(readFileSync(`${folder}/fragment.jsonc`, "utf8")).value as {
    id: string;
  };
  const aspect = parseJsonc(readFileSync(`${folder}/fragment.client.jsonc`, "utf8"))
    .value as Aspect;
  const bundles = new Map<string, Record<string, string>>();
  for (const { point, data } of aspect.extensions ?? []) {
    if (point !== "l10n") continue;
    if (data.namespace !== undefined && data.namespace !== manifest.id) continue;
    const locale = data.locale as string;
    bundles.set(locale, {
      ...bundles.get(locale),
      ...(data.messages as Record<string, string>),
    });
  }
  return { id: manifest.id, derived: derivedKeys(aspect), bundles };
}

/** The English keys: the derived ones and the `en` bundle's. */
export function englishKeys(texts: FragmentTexts): string[] {
  return [
    ...new Set([...texts.derived.keys(), ...Object.keys(texts.bundles.get("en") ?? {})]),
  ].sort();
}
