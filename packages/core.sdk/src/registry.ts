// PROTOTYPE: one table for every adapter provider and every command of an app runtime.
//
// Consolidates five mechanisms (docs/platform-notes.md §1):
//   - workspace.core `Adaptable` / `AdaptersRegistry` (class keys, 3 levels, `adapterId`):
//     statewalker-platform packages/workspace.core/src/public/types/{adaptable,adapters-registry}.ts
//   - shared-adapters `newAdapter` (string key, parent walk over a plain ctx):
//     statewalker-shared packages/shared-adapters/src/new-adapter.ts
//   - do-active-runtime `porcelain.js` (string tokens, `when`, async lookup):
//     statewalker-platform branch prototype/do-active-runtime, prototypes/do-active-runtime/src/porcelain.js
//   - the walkthrough's typed tokens and the consolidation note's "shared-adapters 2"
//     (statewalker-root subjects/platform/research/porcelain-{walkthrough,runtime-consolidation}.md)
//
// Kept: a string id is the key (tokens.ts adds the type); providers carry level, priority and a
// declared condition (MIME patterns), as data the registry can list and explain; lookup is
// synchronous (adaptable.ts). Commands sit in the same table so a fragment's removal takes both.

import type { Adaptable, Level } from "./adaptable.js";
import type { AskCaller, MenuGroup, MenuItem, SettingSpec, SettingsGroup } from "./fragment.js";
import type { JsonSchema } from "./json-schema.js";
import type { CallPlace, Principal } from "./runtime-api.js";
import { type CommandAccess, type CommandLabels, type HttpRoute, takesTag } from "./tokens.js";
import type { SlotFilling, ViewType } from "./views.js";

/** A message bundle as the registry keeps it: whose keys (namespace), from whom (source), and
 * whether the namespace's owner gave it (the fragment or a sidecar of it) or a pack. */
/** A fragment's asset files: its own (no locale), or a sidecar's for its main fragment. */
export interface Assets {
  namespace: string;
  source: string;
  locale?: string;
  /** The folder under the source's `assets/` the files are in (a multi-locale sidecar's locale). */
  dir?: string;
  files: readonly string[];
}

export interface Bundle {
  locale: string;
  namespace: string;
  source: string;
  owner: boolean;
  /** Among the owner's texts, which win (ADR fragment-and-key-naming): the application's messages
   * (3) over a single-locale sidecar's (2) over a multi-locale sidecar's (1) over the fragment's
   * own (0). Packs are not ranked. */
  rank?: number;
  /** The application's own rewording (`Application.messages`, statewalker-root#916). */
  application?: boolean;
  messages: Readonly<Record<string, string>>;
}

export interface Provider {
  id: string;
  level: Level;
  /** Who contributed it: "runtime" or a fragment id. */
  source: string;
  /** Higher wins; default 0. */
  priority?: number;
  /** The condition, as data: "text/markdown", "image/*". With `extensions` too, either matches;
   * with neither, every handle of the level. */
  mime?: readonly string[];
  /** Names it takes by their ending: ".md", ".pdf" (a resource whose type the table does not know). */
  extensions?: readonly string[];
  /** What people call it ("Text Editor"): an editor's name in Open With and the settings. */
  title?: string;
  /** Reachable as resource+<view>://…; its adapter has `open(params, context)`. */
  view?: string;
  /** Views the handle must offer (some provider of each takes it) for this one to take it. */
  needs?: readonly string[];
  /** A view whose result depends only on its resource: cached per (params, version, revision). */
  cache?: boolean;
  /** What it is, as data (`provide(Token, { facts })`): readable without `create`. */
  facts?: Readonly<Record<string, unknown>>;
  /** Created for each caller (`adapter(Token, …)`, `Adaptable.getFor`): `create` gets the
   * caller, and the handle caches only the runtime's. */
  perCaller?: boolean;
  create: (handle: Adaptable, o?: { caller?: string }) => unknown;
}

export interface Command extends CommandLabels {
  id: string;
  source: string;
  title?: string;
  /** The one user it is for (a tool of their own outside server): it is listed for them alone
   * (`commands`, `commandsFor`), and its `run` refuses anyone else. Everyone's when absent. */
  only?: string;
  access: CommandAccess;
  expose: readonly string[];
  /** Whether a page's text may have it run, and when (`CommandToken.embed`). */
  embed?: "at-once" | "once-asked";
  /** The argument a text may leave out: its own file (`CommandToken.embedIn`). */
  embedIn?: string;
  input?: JsonSchema;
  /** Its result's JSON Schema, when its token declares one. */
  output?: JsonSchema;
  /** Its declared errors' data schemas, by code. */
  errors?: Readonly<Record<string, JsonSchema>>;
  /** The route it answers at, under its fragment (`source`). */
  http?: HttpRoute;
  /** `caller`: the caller's token (`CommandScope.caller`), server-side only; `ask`: how the call
   * asks that caller in band (`CommandScope.ask`); `page`: the page it came from
   * (`CommandScope.page`); `at`: where it shows its result (`CommandScope.target`). */
  run: (
    args: unknown,
    caller?: string,
    ask?: AskCaller,
    page?: string,
    at?: CallPlace,
  ) => Promise<unknown>;
}

/** What it takes to choose a command and to call it, as plain data. */
export interface CommandCard {
  id: string;
  title?: string;
  description?: string;
  categories?: string[];
  tags?: string[];
  access: CommandAccess;
  /** The JSON Schema of its arguments. */
  input?: JsonSchema;
}
export const commandCard = (c: Command): CommandCard => ({
  id: c.id,
  ...(c.title ? { title: c.title } : {}),
  ...(c.description ? { description: c.description } : {}),
  ...(c.categories ? { categories: [...c.categories] } : {}),
  ...(c.tags ? { tags: [...c.tags] } : {}),
  access: c.access,
  ...(c.input ? { input: c.input } : {}),
});

export class Registry {
  #providers: Provider[] = [];
  #commands = new Map<string, Command>();
  /** View object types (src/views), by type name, with who contributed each. */
  #viewTypes = new Map<string, ViewType & { source: string }>();
  #menus: (MenuItem & { source: string })[] = [];
  #menuGroups: (MenuGroup & { source: string })[] = [];
  #fillings: (SlotFilling & { source: string })[] = [];
  #settingsGroups: (SettingsGroup & { source: string })[] = [];
  #settings: (SettingSpec & { source: string })[] = [];
  #bundles: Bundle[] = [];
  #assets: Assets[] = [];
  /** The fragments contributed here (`contribute`), sidecars included. */
  #fragments = new Set<string>();
  revision = 0;

  addFragment(id: string): void {
    this.#fragments.add(id);
  }

  /** The fragments of the runtime, by id: those that contributed nothing too. */
  fragments(): string[] {
    return [...this.#fragments];
  }

  add(provider: Provider): () => void {
    this.#providers.push(provider);
    this.revision++;
    return () => {
      const i = this.#providers.indexOf(provider);
      if (i < 0) return;
      this.#providers.splice(i, 1);
      this.revision++;
    };
  }

  /** Adds it; returns what takes it out again (a fragment that adds commands while it runs). */
  addCommand(command: Command): () => void {
    if (this.#commands.has(command.id)) throw new Error(`Command "${command.id}" is taken`);
    this.#commands.set(command.id, command);
    this.revision++;
    return () => {
      if (this.#commands.get(command.id) !== command) return;
      this.#commands.delete(command.id);
      this.revision++;
    };
  }

  addViewType(type: ViewType & { source: string }): void {
    if (this.#viewTypes.has(type.type)) throw new Error(`View type "${type.type}" is taken`);
    this.#viewTypes.set(type.type, type);
  }

  addMenu(item: MenuItem & { source: string }): void {
    this.#menus.push(item);
  }

  /** The items of `menu` (every menu's when omitted) whose command exists, in contribution order;
   * `source` (who contributed it) is whose texts translate its title, `access` what its command
   * asks of who runs it, `keywords` the command's: other words it is looked for by. One that names
   * no group is in the first that takes a tag of its command. */
  menus(
    menu?: string,
  ): (MenuItem & { source: string; access: CommandAccess; keywords?: readonly string[] })[] {
    const groups = new Map<string, MenuGroup[]>();
    const groupsOf = (id: string) => {
      const known = groups.get(id) ?? this.menuGroups(id).filter((g) => g.takes?.length);
      groups.set(id, known);
      return known;
    };
    return this.#menus.flatMap((m) => {
      const command = this.#commands.get(m.command);
      if (!command || (menu && m.menu !== menu)) return [];
      const { kind: _, ...item } = m as MenuItem & { source: string; kind?: string };
      const { access, keywords, tags } = command;
      const group = item.group ?? groupsOf(m.menu).find((g) => takesTag(g.takes, tags))?.id;
      return [
        { ...item, ...(group ? { group } : {}), access, ...(keywords?.length ? { keywords } : {}) },
      ];
    });
  }

  addMenuGroup(group: MenuGroup & { source: string }): void {
    this.#menuGroups.push(group);
  }

  /** The groups declared for `menu`, by order, the first declaration of an id winning. */
  menuGroups(menu: string): (MenuGroup & { source: string })[] {
    const byId = new Map<string, MenuGroup & { source: string }>();
    for (const { kind: _, ...g } of this.#menuGroups as (MenuGroup & {
      source: string;
      kind?: string;
    })[])
      if (g.menu === menu && !byId.has(g.id)) byId.set(g.id, g);
    return [...byId.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  addFilling(filling: SlotFilling & { source: string }): void {
    this.#fillings.push(filling);
  }

  /** What fragments show in `slot`, by order; what runs a command that is not there is left out. */
  fillings(slot: string): (SlotFilling & { source: string })[] {
    return this.#fillings
      .filter((f) => f.slot === slot && this.#commands.has(f.command))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  addMessages(bundle: Bundle): void {
    // two sidecars of one kind giving one namespace's texts in one locale: which wins is undecided
    const taken =
      bundle.owner &&
      bundle.rank &&
      this.#bundles.find(
        (b) =>
          b.owner &&
          b.rank === bundle.rank &&
          b.namespace === bundle.namespace &&
          b.locale.toLowerCase() === bundle.locale.toLowerCase(),
      );
    if (taken)
      throw new Error(
        `Fragment "${bundle.source}": the texts of "${bundle.namespace}" in "${bundle.locale}" are already given by "${taken.source}"`,
      );
    this.#bundles.push(bundle);
  }

  addAssets(assets: Assets): void {
    this.#assets.push(assets);
  }

  /** Every fragment's asset files, in contribution order. */
  assets(): readonly Assets[] {
    return this.#assets;
  }

  /** Every message bundle, in contribution order. */
  bundles(): readonly Bundle[] {
    return this.#bundles;
  }

  addSettingsGroup(group: SettingsGroup & { source: string }): void {
    this.#settingsGroups.push(group);
  }

  /** `setting.key` is the full key, "<fragment-id>/<key>". */
  addSetting(setting: SettingSpec & { source: string }): void {
    if (this.#settings.some((s) => s.key === setting.key))
      throw new Error(`Setting "${setting.key}" is taken`);
    this.#settings.push(setting);
  }

  /**
   * The settings and their groups: every group a setting names and that group's parents, the
   * first declaration of an id winning, else titled after its last segment. Groups by order, then
   * title (parents before children); settings by order within a group, then contribution order.
   */
  settings(): {
    groups: (SettingsGroup & { parent?: string; source?: string })[];
    settings: (SettingSpec & { source: string })[];
  } {
    const strip = <T extends object>(o: T): T => {
      const { kind: _, ...rest } = o as T & { kind?: string };
      return rest as T;
    };
    const settings = this.#settings
      .map((s, i) => ({ s: strip(s), i }))
      .sort((a, b) => (a.s.order ?? 0) - (b.s.order ?? 0) || a.i - b.i)
      .map(({ s }) => s);
    const ids = new Set<string>();
    // the groups with settings, and those that show a view; each with its parents
    for (const group of [
      ...settings.map((s) => s.group),
      ...this.#settingsGroups.filter((g) => g.view).map((g) => g.id),
    ])
      group.split(".").forEach((_, i, parts) => {
        ids.add(parts.slice(0, i + 1).join("."));
      });
    const groups = [...ids].map((id): SettingsGroup & { parent?: string; source?: string } => {
      const declared = this.#settingsGroups.find((g) => g.id === id);
      const last = id.slice(id.lastIndexOf(".") + 1);
      const dot = id.lastIndexOf(".");
      return {
        ...(declared ? strip(declared) : { id, title: last[0]?.toUpperCase() + last.slice(1) }),
        ...(dot > 0 ? { parent: id.slice(0, dot) } : {}),
      };
    });
    // a parent before its children: sort siblings, then walk the tree
    const sorted = (parent?: string): typeof groups =>
      groups
        .filter((g) => g.parent === parent)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title))
        .flatMap((g) => [g, ...sorted(g.id)]);
    return { groups: sorted(), settings };
  }

  viewType(type: string): ViewType | undefined {
    return this.#viewTypes.get(type);
  }

  command(id: string): Command | undefined {
    return this.#commands.get(id);
  }

  /** The commands `principal` may ask for, by id: those of their level and, for their agent, those
   * exposed to agents; another user's own (`Command.only`) never. Every command without one (the
   * runtime's own work). What may run is checked at each call, with their token. */
  commandsFor(
    principal?: Pick<Principal, "level" | "agent"> & Partial<Pick<Principal, "user">>,
  ): Command[] {
    const levels = ["read", "write", "admin"];
    return [...this.#commands.values()].filter(
      (c) =>
        !principal ||
        ((c.only === undefined || c.only === principal.user) &&
          levels.indexOf(c.access) <= levels.indexOf(principal.level) &&
          (principal.agent === undefined || c.expose.includes("agent"))),
    );
  }

  /** Everyone's commands, and those of `user` alone (`Command.only`) when named. */
  commands(user?: string): { id: string; source: string; title?: string }[] {
    return [...this.#commands.values()]
      .filter((c) => c.only === undefined || c.only === user)
      .map(({ id, source, title }) => ({ id, source, title }));
  }

  /** Every provider, in registration order. */
  providers(): readonly Provider[] {
    return this.#providers;
  }

  /** Is anything registered under this adapter or command id (at any level, any MIME)? */
  has(id: string): boolean {
    return this.#commands.has(id) || this.#providers.some((p) => p.id === id);
  }

  removeSource(source: string): void {
    this.#fragments.delete(source);
    this.#providers = this.#providers.filter((p) => p.source !== source);
    for (const [id, c] of this.#commands) if (c.source === source) this.#commands.delete(id);
    for (const [id, t] of this.#viewTypes) if (t.source === source) this.#viewTypes.delete(id);
    this.#menus = this.#menus.filter((m) => m.source !== source);
    this.#menuGroups = this.#menuGroups.filter((g) => g.source !== source);
    this.#fillings = this.#fillings.filter((f) => f.source !== source);
    this.#settingsGroups = this.#settingsGroups.filter((g) => g.source !== source);
    this.#settings = this.#settings.filter((s) => s.source !== source);
    this.#bundles = this.#bundles.filter((b) => b.source !== source);
    this.#assets = this.#assets.filter((a) => a.source !== source);
    this.revision++;
  }

  /** Providers serving `handle`, best first; every id when `id` is omitted. */
  match(handle: Adaptable, id?: string): Provider[] {
    return this.#match(handle, (p) => !id || p.id === id, new Set());
  }

  /** The providers of view `name` for this handle, best first. */
  views(handle: Adaptable, name: string): Provider[] {
    return this.#match(handle, (p) => p.view === name, new Set());
  }

  /** The best provider of view `name` for this handle. */
  view(handle: Adaptable, name: string): Provider | undefined {
    return this.views(handle, name)[0];
  }

  /** `seen`: the views being checked for `needs` (a provider needing a view whose provider
   * needs it back takes nothing). */
  #match(handle: Adaptable, pick: (p: Provider) => boolean, seen: Set<string>): Provider[] {
    return this.#providers
      .filter(
        (p) =>
          p.level === handle.level &&
          pick(p) &&
          takes(p, handle) &&
          (p.needs ?? []).every(
            (n) =>
              !seen.has(n) &&
              this.#match(handle, (q) => q.view === n, new Set([...seen, n])).length > 0,
          ),
      )
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  }
}

/** A provider's condition: its MIME types or its extensions (either), none: every handle. */
function takes(p: Provider, handle: Adaptable): boolean {
  if (!p.mime && !p.extensions) return true;
  const name = ((handle as { path?: string }).path ?? "").toLowerCase();
  return (
    (!!p.mime && mimeMatches(p.mime, handle.mime)) ||
    (!!p.extensions && p.extensions.some((e) => name.endsWith(e.toLowerCase())))
  );
}

function mimeMatches(patterns: readonly string[] | undefined, mime: string | undefined): boolean {
  if (!patterns) return true;
  return patterns.some(
    (p) => p === mime || (p.endsWith("/*") && !!mime?.startsWith(p.slice(0, -1))),
  );
}
