import { Validator } from "@cfworker/json-schema";
import type { ActivationContext, Extension } from "@statewalker/kernel-legacy.core";
import {
  SETTINGS_CATEGORIES_POINT,
  SETTINGS_POINT,
  SETTINGS_VIEW,
  SYSTEM_SETTINGS_ID,
} from "./archive.js";
import { SettingsError } from "./errors.js";

/** A setting's value: what the settings' schemas allow. */
export type SettingValue = string | number | boolean;

/** One fragment's settings values, by key. */
export type SettingsValues = Readonly<Record<string, SettingValue>>;

/** A setting's schema, as the `settings` point takes it (JSON Schema 2020-12). */
export interface SettingSchema {
  readonly type: "string" | "number" | "integer" | "boolean";
  readonly title?: string;
  readonly description?: string;
  readonly default?: SettingValue;
  readonly enum?: readonly (string | number)[];
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
  /**
   * Left out of the settings page and the search: the value is stored, read and reset like any
   * other, edited by the fragment's own view (a category view).
   */
  readonly hidden?: boolean;
}

/** The data of an extension to `settings`. */
export interface SettingsPageData {
  readonly title?: string;
  readonly description?: string;
  readonly order?: number;
  /** The category the page is a section of, `<fragment-id>/<category-id>`; its own by default. */
  readonly category?: string;
  readonly schema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, SettingSchema>>;
  };
}

/** One setting, as the settings view renders it. */
export interface SettingsField {
  readonly key: string;
  readonly type: SettingSchema["type"];
  /** The schema's `title`, else the key. */
  readonly title: string;
  readonly description?: string;
  /** The schema's default, when it is valid against the setting's schema. */
  readonly default?: SettingValue;
  readonly enum?: readonly (string | number)[];
  /** Each `enum` value's label, in order: `settings.<key>.enum.<value>`, else the value. */
  readonly enumTitles?: readonly string[];
  /** `hidden` in its schema: the view and the search leave it out (the model never lists it). */
  readonly hidden?: true;
  readonly schema: SettingSchema;
}

/** A fragment's settings page. */
export interface SettingsPage {
  /** The contributing fragment: its values' namespace. */
  readonly fragment: string;
  /** The page's title, else the fragment's id. */
  readonly title: string;
  readonly description?: string;
  readonly order: number;
  /** The category the page names (`<fragment-id>/<category-id>`), if any. */
  readonly category?: string;
  /** The settings, in the schema's order. */
  readonly fields: readonly SettingsField[];
}

/** What the settings view shows: every page, and each page's values. */
export interface SettingsState {
  readonly pages: readonly SettingsPage[];
  /** The values of each page's fragment, defaults applied. */
  readonly values: Readonly<Record<string, SettingsValues>>;
  /**
   * The keys each fragment has a value set for that is not its default (the view's "modified"
   * marker), in schema order; a fragment with none is left out.
   */
  readonly modified: Readonly<Record<string, readonly string[]>>;
}

/** The data of an extension to `settings-categories`: a category of the settings. */
export interface SettingsCategoryData {
  /** Unique in the contributing fragment; the category's identity is `<fragment-id>/<id>`. */
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** A lucide icon's name, kebab case. */
  readonly icon?: string;
  /** Categories are sorted by order (0 by default), then title. */
  readonly order?: number;
  /** The category it is nested in, `<fragment-id>/<category-id>`; a root without one. */
  readonly parent?: string;
  /** More words a search finds the category by (its view's contents, say). */
  readonly keywords?: readonly string[];
}

/** A category of the settings, as the settings view shows it (a node of the tree). */
export interface SettingsCategory {
  /** `<fragment-id>/<id>`; a page naming no (contributed) category: its fragment's id. */
  readonly id: string;
  readonly fragment: string;
  /** The title, in the interface language. */
  readonly title: string;
  readonly description?: string;
  readonly icon?: string;
  readonly order: number;
  /** The parent's id, when it is contributed and makes no cycle. */
  readonly parent?: string;
  readonly keywords: readonly string[];
  /** Whether the category has a view of its own (its extension's reference). */
  readonly hasView: boolean;
  /** A page's own category (no `settings-categories` extension behind it). */
  readonly implicit: boolean;
  /** Its sections: the pages naming it, by order then title. */
  readonly pages: readonly SettingsPage[];
  /** The categories nested in it, by order then title. */
  readonly children: readonly SettingsCategory[];
}

/** One category a search found, with the settings that match, page by page. */
export interface SettingsMatch {
  readonly category: SettingsCategory;
  /** Whether the category itself matched (title, description, keywords): its view shows. */
  readonly matched: boolean;
  readonly pages: readonly {
    readonly page: SettingsPage;
    readonly fields: readonly SettingsField[];
  }[];
}

/** What a settings surface is asked to show: a category, a search. */
export interface SettingsReveal {
  readonly category?: string;
  readonly query?: string;
  /** Grows with every request, so a surface applies each one once. */
  readonly seq: number;
}

/** The settings dialog's state. */
export interface SettingsDialogState {
  readonly open: boolean;
}

/** What the settings need of system.workbench: opening the settings view. */
export interface SettingsWorkbench {
  open(id: string): unknown;
  setActive?(id: string): unknown;
}

/**
 * One fragment's settings: what the client API gives a fragment for its own values. It reads
 * and writes only that fragment's namespace and only the keys its schema declares.
 */
export interface FragmentSettings {
  /** The values: each stored one valid against its schema, else the schema's default. */
  values(): SettingsValues;
  /** One value, as `values()` gives it; `undefined` for a key without value or default. */
  get(key: string): SettingValue | undefined;
  /** Store a value. Throws `SettingsError` (`unknown-fragment`, `unknown-setting`, `invalid-value`). */
  set(key: string, value: unknown): void;
  /** Forget the stored value of `key` (every key when none is given): the default applies. */
  reset(key?: string): void;
  /** Called at once, then after each change of these values. Returns a disposer. */
  observe(listener: (values: SettingsValues) => void): () => void;
}

/**
 * What the settings view needs of the fragments' secrets (system.profile's `FragmentSecrets` fits,
 * statewalker-root#265): each resolved fragment's declared secrets and whether each is set, never
 * a value, and a fragment's scope to set or clear one.
 */
export interface SettingsSecrets {
  state(): SettingsSecretsState;
  /** Called at once, then after every change. Returns a disposer. */
  observe(listener: (state: SettingsSecretsState) => void): () => void;
  of(fragment: string): {
    put(name: string, value: string): Promise<void>;
    delete(name: string): Promise<void>;
    /** The names that have a value (declared secrets and families' members). */
    names(): Promise<string[]>;
  };
}

/**
 * What a category view gets of its contributor's secrets (`SettingsCategoryProps.secrets`): that
 * fragment's scope alone, to set and clear the names it declares (and its families' members) and
 * to list the names that have a value; never a value, never another fragment's names.
 */
export interface CategorySecrets {
  /** Store a value. Throws system.profile's `SecretsError` (an undeclared name), `VaultLockedError`. */
  put(name: string, value: string): Promise<void>;
  /** Forget a value. Throws as `put`. */
  delete(name: string): Promise<void>;
  /** The contributor's names that have a value, sorted. Throws while the vault is not unlocked. */
  names(): Promise<string[]>;
  /** The vault's status. */
  state(): { readonly status: SettingsSecretsState["status"] };
  /**
   * Called at once, then after every change of the secrets (the vault's status, a value set or
   * cleared: call `names()` again). Returns a disposer.
   */
  observe(
    listener: (state: { readonly status: SettingsSecretsState["status"] }) => void,
  ): () => void;
}

/** The fragments' secrets as the settings view shows them. */
export interface SettingsSecretsState {
  /** The vault's status: the secrets can be entered only while it is `unlocked`. */
  readonly status: "absent" | "locked" | "unlocked" | "corrupt";
  readonly fragments: readonly {
    readonly fragment: string;
    readonly secrets: readonly {
      readonly name: string;
      readonly title: string;
      readonly description?: string;
      /** Whether a value is stored (a family: any member); absent while the vault is not unlocked. */
      readonly set?: boolean;
      /** A family of secrets (`<name>_<SUFFIX>`, system.profile's `"family": true`). */
      readonly family?: boolean;
      /** A family's set members' names; absent while the vault is not unlocked. */
      readonly members?: readonly string[];
    }[];
  }[];
}

/** The settings model: every enabled fragment's page, and the values in the user's profile. */
export interface Settings {
  /** The fragments' secrets, when the host wires them (`createSystemSettings({ secrets })`). */
  readonly secrets?: SettingsSecrets;
  /** The pages of the fragments resolved now, by order, then title. */
  pages(): readonly SettingsPage[];
  page(fragment: string): SettingsPage | undefined;
  /** The settings of the fragment `fragment`, scoped to its namespace. */
  of(fragment: string): FragmentSettings;
  /** The categories, depth first (each node with its pages and children). */
  categories(): readonly SettingsCategory[];
  /** The root categories, each with its children. */
  tree(): readonly SettingsCategory[];
  category(id: string): SettingsCategory | undefined;
  /**
   * The secrets scope a category's view gets: its contributor's (`CategorySecrets`); `undefined`
   * without the host's secrets, for an unknown category, or a page's implicit one.
   */
  categorySecrets(id: string): CategorySecrets | undefined;
  /** The view a category contributes (a React component), resolved through the host. */
  view(id: string): Promise<unknown>;
  /**
   * The settings whose label, description or key (with their page's and category's texts) hold
   * every word of `query`, category by category; a category found by its own texts comes with
   * all its settings. An empty query gives every category.
   */
  search(query: string): readonly SettingsMatch[];
  /** Forget every value of the pages of a category. */
  resetCategory(id: string): void;
  /**
   * Show the settings: the view (when the host wired the workbench), else the dialog, asked to
   * reveal `target`. Answers where they show.
   */
  open(target?: { readonly category?: string; readonly query?: string }): "view" | "dialog";
  /** Show the settings dialog, asked to reveal `target`. */
  openDialog(target?: { readonly category?: string; readonly query?: string }): void;
  closeDialog(): void;
  dialog(): SettingsDialogState;
  /** Called at once, then on every change. Returns a disposer. */
  observeDialog(listener: (state: SettingsDialogState) => void): () => void;
  /** The last request to reveal something, if any. */
  revealed(): SettingsReveal | undefined;
  /** Called at once, then on every request. Returns a disposer. */
  observeReveal(listener: (reveal: SettingsReveal | undefined) => void): () => void;
  /**
   * A window applied the request `seq`: it is cleared (when still the last), so a window mounted
   * later (the activity bar's Settings entry, after closing) does not apply it again.
   */
  consumeReveal(seq: number): void;
  /** A text of the settings view itself (system.settings' key `key`), in the interface language. */
  text(key: string, fallback: string, params?: Readonly<Record<string, unknown>>): string;
  /**
   * A text of fragment `namespace` (its key `key`, `fallback` the default language's), its
   * `{name}` filled from `params`: what a category's view gets as its `text`.
   */
  textIn(
    namespace: string,
    key: string,
    fallback: string,
    params?: Readonly<Record<string, unknown>>,
  ): string;
  state(): SettingsState;
  /**
   * Called at once, then after every change (pages, values, or the interface language: labels and
   * `text` follow it). Returns a disposer.
   */
  observe(listener: (state: SettingsState) => void): () => void;
}

/** The part of the user's profile the values are kept in: system.profile's store. */
export interface SettingsStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  delete(key: string): void;
}

/** The version of the stored form, `{ version: 1, values: { <key>: <value> } }`. */
export const SETTINGS_VERSION = 1;

/** The profile key of a fragment's values: `settings/<fragment-id>`. */
export const settingsKey = (fragment: string) => `settings/${fragment}`;

/** The stored form of a fragment's values. */
export interface StoredSettings {
  readonly version: typeof SETTINGS_VERSION;
  readonly values: Readonly<Record<string, unknown>>;
}

/**
 * What the settings need of system.l10n (its `L10n` model fits): a fragment's key's text with the
 * contribution's inline text as the fallback, and a change subscription.
 */
export interface SettingsL10n {
  text(
    namespace: string,
    key: string,
    options?: { readonly fallback?: string; readonly params?: Readonly<Record<string, unknown>> },
  ): string;
  /** Called at once, then after every change (the language, or the bundles). */
  observe(listener: () => void): () => void;
}

export interface SystemSettingsOptions {
  /** Where the values are kept (system.profile's store); in memory by default. */
  readonly profile?: SettingsStore;
  /**
   * system.l10n's model: the pages' labels are read under keys derived from the contribution
   * (`settings.title`, `settings.<key>.title`, ...) in the contributor's namespace, the inline
   * texts as the default language's. Without it, the inline texts.
   */
  readonly l10n?: SettingsL10n;
  /**
   * The fragments' secrets (system.profile's `secrets`): the settings view shows each fragment's
   * declared secrets, entered there into the vault. Without it, the view shows none.
   */
  readonly secrets?: SettingsSecrets;
  /**
   * system.workbench's model: `open` shows the settings view in it. Without it, `open` shows the
   * settings dialog.
   */
  readonly workbench?: SettingsWorkbench;
}

/** The system.settings fragment's headless code. */
export interface SystemSettings {
  readonly settings: Settings;
  /** Activate the client aspect: follow the `settings` point. Returns the cleanup. */
  activate(context: ActivationContext): () => void;
  /**
   * Delete a fragment's stored values: the host's `removeData` (a removal "with data") calls it.
   * A plain removal or a disable keeps them.
   */
  removeData(fragment: string): void;
}

function memoryStore(): SettingsStore {
  const items = new Map<string, string>();
  return {
    get: (key) => {
      const text = items.get(key);
      return text === undefined ? undefined : JSON.parse(text);
    },
    set: (key, value) => {
      items.set(key, JSON.stringify(value));
    },
    delete: (key) => {
      items.delete(key);
    },
  };
}

/** A compiled page: its fields (inline labels) and a validator per setting. */
interface Compiled {
  readonly page: SettingsPage;
  readonly validators: ReadonlyMap<string, Validator>;
}

/** A text of a contribution: the key in the namespace, the inline text as the fallback. */
type TextOf = (namespace: string, key: string, fallback: string) => string;

/**
 * The page in the interface language: its title and description (`settings.title`,
 * `settings.description`), each setting's (`settings.<key>.title`, `.description`) and each
 * choice's (`settings.<key>.enum.<value>`), read in the contributor's namespace.
 */
function localize(page: SettingsPage, text: TextOf): SettingsPage {
  const ns = page.fragment;
  return {
    ...page,
    title: text(ns, "settings.title", page.title),
    ...(page.description === undefined
      ? {}
      : { description: text(ns, "settings.description", page.description) }),
    fields: page.fields.map((field) => ({
      ...field,
      title: text(ns, `settings.${field.key}.title`, field.title),
      ...(field.description === undefined
        ? {}
        : { description: text(ns, `settings.${field.key}.description`, field.description) }),
      ...(field.enum === undefined
        ? {}
        : {
            enumTitles: field.enum.map((value) =>
              text(ns, `settings.${field.key}.enum.${value}`, String(value)),
            ),
          }),
    })),
  };
}

function validatorOf(schema: SettingSchema): Validator | undefined {
  const { hidden: _hidden, ...validated } = schema;
  try {
    return new Validator(validated as never, "2020-12", false);
  } catch {
    return undefined; // a pattern JavaScript cannot compile: nothing validates, nothing is stored
  }
}

function problemOf(validator: Validator | undefined, value: unknown): string | undefined {
  if (!validator) return "the setting's schema cannot be compiled";
  // JSON Schema validators accept Infinity and NaN as numbers, but the profile stores JSON,
  // where they become null: refuse them before they replace a stored value.
  if (typeof value === "number" && !Number.isFinite(value)) return "the number is not finite";
  let result: ReturnType<Validator["validate"]>;
  try {
    result = validator.validate(value);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  if (result.valid) return undefined;
  return result.errors.map((e) => e.error).join("; ") || "schema violation";
}

function compile(extension: Extension): Compiled {
  const data = extension.data as SettingsPageData;
  const validators = new Map<string, Validator>();
  const fields: SettingsField[] = [];
  for (const [key, schema] of Object.entries(data.schema.properties)) {
    const validator = validatorOf(schema);
    if (validator) validators.set(key, validator);
    const valid = schema.default !== undefined && !problemOf(validator, schema.default);
    fields.push({
      key,
      type: schema.type,
      title: schema.title ?? key,
      ...(schema.description === undefined ? {} : { description: schema.description }),
      ...(valid ? { default: schema.default } : {}),
      ...(schema.enum === undefined
        ? {}
        : { enum: schema.enum, enumTitles: schema.enum.map((value) => String(value)) }),
      ...(schema.hidden === true ? { hidden: true as const } : {}),
      schema,
    });
  }
  return {
    page: {
      fragment: extension.contributor,
      title: data.title ?? extension.contributor,
      ...(data.description === undefined ? {} : { description: data.description }),
      order: data.order ?? 0,
      ...(data.category === undefined ? {} : { category: data.category }),
      fields,
    },
    validators,
  };
}

function byOrder(a: SettingsPage, b: SettingsPage): number {
  return (
    a.order - b.order || a.title.localeCompare(b.title) || a.fragment.localeCompare(b.fragment)
  );
}

/** A contributed category, as read from its extension. */
interface ContributedCategory {
  readonly id: string;
  readonly localId: string;
  readonly fragment: string;
  readonly data: SettingsCategoryData;
  readonly extension: Extension;
}

/** The lower-case words of a query. */
const wordsOf = (query: string) =>
  query
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");

/** Whether `text` holds every word. */
const holds = (text: string, words: readonly string[]) => {
  const lower = text.toLocaleLowerCase();
  return words.every((word) => lower.includes(word));
};

const byCategoryOrder = (a: SettingsCategory, b: SettingsCategory) =>
  a.order - b.order || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

export function createSystemSettings(options: SystemSettingsOptions = {}): SystemSettings {
  const profile = options.profile ?? memoryStore();
  const { l10n } = options;
  const text: TextOf = (namespace, key, fallback) =>
    l10n ? l10n.text(namespace, key, { fallback }) : fallback;
  const textIn = (
    namespace: string,
    key: string,
    fallback: string,
    params?: Readonly<Record<string, unknown>>,
  ) =>
    l10n
      ? l10n.text(namespace, key, { fallback, ...(params ? { params } : {}) })
      : fallback.replace(/\{([\w.-]+)\}/g, (whole, name: string) =>
          params && Object.hasOwn(params, name) ? String(params[name]) : whole,
        );
  /** The pages by fragment: the first extension read per fragment. */
  let compiled = new Map<string, Compiled>();
  /** Observers, each with the JSON of what it saw last: told only of a change. */
  const watchers = new Set<{
    read: () => unknown;
    seen: string;
    call: (value: never) => void;
    /** Told of every language change too (the view's own texts follow it). */
    texts: boolean;
  }>();

  /** The stored values of a fragment, as stored (any keys), or none. */
  function stored(fragment: string): Record<string, unknown> {
    let read: unknown;
    try {
      read = profile.get(settingsKey(fragment));
    } catch (error) {
      console.error(`[system.settings] reading ${fragment}'s values failed:`, error);
      return {};
    }
    const form = read as Partial<StoredSettings> | undefined;
    if (
      !form ||
      typeof form !== "object" ||
      form.version !== SETTINGS_VERSION ||
      !form.values ||
      typeof form.values !== "object" ||
      Array.isArray(form.values)
    ) {
      return {};
    }
    return { ...form.values };
  }

  function valuesOf(fragment: string): SettingsValues {
    const page = compiled.get(fragment);
    if (!page) return {};
    const raw = stored(fragment);
    const values: Record<string, SettingValue> = {};
    for (const field of page.page.fields) {
      const value = raw[field.key];
      if (Object.hasOwn(raw, field.key) && !problemOf(page.validators.get(field.key), value)) {
        values[field.key] = value as SettingValue;
      } else if (field.default !== undefined) {
        values[field.key] = field.default;
      }
    }
    return values;
  }

  /** The page as shown: without its hidden settings; none when every setting is hidden. */
  function shown(page: SettingsPage): SettingsPage | undefined {
    if (!page.fields.some((f) => f.hidden)) return localize(page, text);
    const fields = page.fields.filter((f) => !f.hidden);
    return fields.length === 0 ? undefined : localize({ ...page, fields }, text);
  }

  const pages = () =>
    [...compiled.values()]
      .map((c) => shown(c.page))
      .filter((p): p is SettingsPage => p !== undefined)
      .sort(byOrder);

  /** Write a fragment's stored values (none: the key is deleted). Profile errors are thrown. */
  function write(fragment: string, values: Record<string, unknown>) {
    if (Object.keys(values).length === 0) profile.delete(settingsKey(fragment));
    else profile.set(settingsKey(fragment), { version: SETTINGS_VERSION, values });
  }

  /** Call `listener` with `read()` at once, then whenever it changes. Returns a disposer. */
  function watch<T>(read: () => T, listener: (value: T) => void, texts = false): () => void {
    const value = read();
    const entry = {
      read,
      seen: JSON.stringify(value),
      call: listener as (value: never) => void,
      texts,
    };
    watchers.add(entry);
    listener(value);
    return () => {
      watchers.delete(entry);
    };
  }

  /** Tell each observer whose value changed; with `texts`, the model's observers in any case. */
  function notify(texts = false) {
    for (const entry of [...watchers]) {
      if (!watchers.has(entry)) continue;
      const value = entry.read();
      const seen = JSON.stringify(value);
      if (seen === entry.seen && !(texts && entry.texts)) continue;
      entry.seen = seen;
      try {
        entry.call(value as never);
      } catch (error) {
        console.error("[system.settings] a listener threw:", error);
      }
    }
  }

  function scoped(fragment: string): FragmentSettings {
    const values = () => valuesOf(fragment);
    return {
      values,
      get: (key) => {
        const all = values();
        return Object.hasOwn(all, key) ? all[key] : undefined;
      },
      set(key, value) {
        const page = compiled.get(fragment);
        if (!page) throw new SettingsError("unknown-fragment", fragment);
        if (!page.page.fields.some((f) => f.key === key)) {
          throw new SettingsError("unknown-setting", fragment, key);
        }
        const problem = problemOf(page.validators.get(key), value);
        if (problem) throw new SettingsError("invalid-value", fragment, key, problem);
        write(fragment, { ...stored(fragment), [key]: value });
        notify();
      },
      reset(key) {
        if (key === undefined) write(fragment, {});
        else {
          const next = stored(fragment);
          if (!Object.hasOwn(next, key)) return;
          delete next[key];
          write(fragment, next);
        }
        notify();
      },
      observe: (listener) => watch(values, listener),
    };
  }

  /** The contributed categories by identity: the first extension read per identity. */
  let contributed = new Map<string, ContributedCategory>();
  let reveal: SettingsReveal | undefined;
  /** The last request's number, kept when a request is consumed. */
  let revealSeq = 0;
  let dialogOpen = false;
  const revealListeners = new Set<(reveal: SettingsReveal | undefined) => void>();
  const dialogListeners = new Set<(state: SettingsDialogState) => void>();

  function tell<T>(listeners: Set<(value: T) => void>, value: T) {
    for (const listener of [...listeners]) {
      try {
        listener(value);
      } catch (error) {
        console.error("[system.settings] a listener threw:", error);
      }
    }
  }

  /** Every category, built from the contributed ones and the pages, as a tree. */
  function build(): SettingsCategory[] {
    const all = pages();
    type Node = Omit<SettingsCategory, "pages" | "children"> & {
      pages: SettingsPage[];
      children: Node[];
    };
    const nodes = new Map<string, Node>();
    for (const category of contributed.values()) {
      const { data, fragment, localId } = category;
      nodes.set(category.id, {
        id: category.id,
        fragment,
        title: text(fragment, `settings-categories.${localId}.title`, data.title),
        ...(data.description === undefined
          ? {}
          : {
              description: text(
                fragment,
                `settings-categories.${localId}.description`,
                data.description,
              ),
            }),
        ...(data.icon === undefined ? {} : { icon: data.icon }),
        order: data.order ?? 0,
        keywords: data.keywords ?? [],
        hasView: category.extension.reference !== undefined,
        implicit: false,
        pages: [],
        children: [],
      });
    }
    for (const page of all) {
      const named = page.category === undefined ? undefined : nodes.get(page.category);
      if (named) named.pages.push(page);
      else {
        nodes.set(page.fragment, {
          id: page.fragment,
          fragment: page.fragment,
          title: page.title,
          ...(page.description === undefined ? {} : { description: page.description }),
          order: page.order,
          keywords: [],
          hasView: false,
          implicit: true,
          pages: [page],
          children: [],
        });
      }
    }
    // A parent is kept when it is there and following parents never comes back to the node.
    const parentOf = (node: Node): string | undefined => {
      const wanted = contributed.get(node.id)?.data.parent;
      if (wanted === undefined || !nodes.has(wanted)) return undefined;
      const seen = new Set([node.id]);
      for (let at: string | undefined = wanted; at !== undefined; ) {
        if (seen.has(at)) return undefined;
        seen.add(at);
        const next: string | undefined = contributed.get(at)?.data.parent;
        at = next !== undefined && nodes.has(next) ? next : undefined;
      }
      return wanted;
    };
    const roots: Node[] = [];
    for (const node of nodes.values()) {
      const parent = parentOf(node);
      if (parent === undefined) roots.push(node);
      else {
        (node as { parent?: string }).parent = parent;
        nodes.get(parent)?.children.push(node);
      }
    }
    const sort = (list: Node[]) => {
      list.sort(byCategoryOrder);
      for (const node of list) {
        node.pages.sort(byOrder);
        sort(node.children);
      }
    };
    sort(roots);
    return roots;
  }

  const flatten = (nodes: readonly SettingsCategory[]): SettingsCategory[] =>
    nodes.flatMap((node) => [node, ...flatten(node.children)]);

  function search(query: string): SettingsMatch[] {
    const words = wordsOf(query);
    const matches: SettingsMatch[] = [];
    for (const category of flatten(build())) {
      const own = [category.title, category.description ?? "", ...category.keywords].join("\n");
      const matched = words.length > 0 && holds(own, words);
      const found = category.pages
        .map((page) => ({
          page,
          fields: page.fields.filter((field) =>
            holds(
              [
                own,
                page.title,
                page.description ?? "",
                field.title,
                field.description ?? "",
                field.key,
                ...(field.enumTitles ?? []),
              ].join("\n"),
              words,
            ),
          ),
        }))
        .filter((entry) => entry.fields.length > 0);
      if (words.length === 0 || matched || found.length > 0) {
        matches.push({ category, matched: words.length === 0 || matched, pages: found });
      }
    }
    return matches;
  }

  function modified(): Record<string, readonly string[]> {
    const out: Record<string, readonly string[]> = {};
    for (const [fragment, page] of compiled) {
      const raw = stored(fragment);
      const keys = page.page.fields
        .filter(
          (field) =>
            !field.hidden &&
            Object.hasOwn(raw, field.key) &&
            !problemOf(page.validators.get(field.key), raw[field.key]) &&
            raw[field.key] !== field.default,
        )
        .map((field) => field.key);
      if (keys.length > 0) out[fragment] = keys;
    }
    return out;
  }

  function requestReveal(target: { readonly category?: string; readonly query?: string } = {}) {
    reveal = {
      ...(target.category === undefined ? {} : { category: target.category }),
      ...(target.query === undefined ? {} : { query: target.query }),
      seq: ++revealSeq,
    };
    tell(revealListeners, reveal);
  }

  function setDialog(open: boolean) {
    if (dialogOpen === open) return;
    dialogOpen = open;
    tell(dialogListeners, { open });
  }

  const settings: Settings = {
    ...(options.secrets ? { secrets: options.secrets } : {}),
    pages,
    page: (fragment) => {
      const found = compiled.get(fragment);
      return found && shown(found.page);
    },
    text: (key, fallback, params) => textIn(SYSTEM_SETTINGS_ID, key, fallback, params),
    textIn,
    of: scoped,
    tree: build,
    categories: () => flatten(build()),
    category: (id) => flatten(build()).find((c) => c.id === id),
    categorySecrets(id) {
      const { secrets } = options;
      const category = contributed.get(id);
      if (!secrets || !category) return undefined;
      const scope = secrets.of(category.extension.contributor);
      const status = () => ({ status: secrets.state().status });
      return {
        put: (name, value) => scope.put(name, value),
        delete: (name) => scope.delete(name),
        names: () => scope.names(),
        state: status,
        observe: (listener) => secrets.observe(() => listener(status())),
      };
    },
    async view(id) {
      const category = contributed.get(id);
      return category?.extension.reference ? category.extension.reference.resolve() : undefined;
    },
    search,
    resetCategory(id) {
      const category = flatten(build()).find((c) => c.id === id);
      // The pages as shown: their hidden settings keep their values.
      for (const page of category?.pages ?? []) {
        const next = stored(page.fragment);
        for (const field of page.fields) delete next[field.key];
        const hidden = compiled.get(page.fragment)?.page.fields.filter((f) => f.hidden) ?? [];
        const kept = Object.fromEntries(
          Object.entries(next).filter(([key]) => hidden.some((f) => f.key === key)),
        );
        write(page.fragment, kept);
      }
      notify();
    },
    open(target) {
      requestReveal(target);
      const { workbench } = options;
      if (!workbench) {
        setDialog(true);
        return "dialog";
      }
      workbench.open(SETTINGS_VIEW);
      workbench.setActive?.(SETTINGS_VIEW);
      return "view";
    },
    openDialog(target) {
      requestReveal(target);
      setDialog(true);
    },
    closeDialog: () => setDialog(false),
    dialog: () => ({ open: dialogOpen }),
    observeDialog(listener) {
      dialogListeners.add(listener);
      listener({ open: dialogOpen });
      return () => {
        dialogListeners.delete(listener);
      };
    },
    revealed: () => reveal,
    consumeReveal(seq) {
      if (reveal?.seq === seq) reveal = undefined;
    },
    observeReveal(listener) {
      revealListeners.add(listener);
      listener(reveal);
      return () => {
        revealListeners.delete(listener);
      };
    },
    state: () => ({
      pages: pages(),
      values: Object.fromEntries(pages().map((p) => [p.fragment, valuesOf(p.fragment)])),
      modified: modified(),
    }),
    observe: (listener) => watch(settings.state, listener, true),
  };

  return {
    settings,
    activate(context) {
      const stop = context.extensions.observe(SETTINGS_POINT, (all) => {
        const next = new Map<string, Compiled>();
        for (const extension of all) {
          if (!next.has(extension.contributor)) next.set(extension.contributor, compile(extension));
        }
        compiled = next;
        notify();
      });
      const stopCategories = context.extensions.observe(SETTINGS_CATEGORIES_POINT, (all) => {
        const next = new Map<string, ContributedCategory>();
        for (const extension of all) {
          const data = extension.data as SettingsCategoryData;
          const id = `${extension.contributor}/${data.id}`;
          if (!next.has(id)) {
            next.set(id, {
              id,
              localId: data.id,
              fragment: extension.contributor,
              data,
              extension,
            });
          }
        }
        contributed = next;
        notify(true);
      });
      // The labels follow the interface language and the bundles.
      const stopL10n = l10n?.observe(() => notify(true));
      return () => {
        stop();
        stopCategories();
        stopL10n?.();
        compiled = new Map();
        contributed = new Map();
        notify();
      };
    },
    removeData(fragment) {
      profile.delete(settingsKey(fragment));
      notify();
    },
  };
}
