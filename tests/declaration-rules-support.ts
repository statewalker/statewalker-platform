// The rules of tests/declaration-rules.test.ts: what the fragments' declarations say to a person or
// an agent, read as data. Each rule returns its offenders, one stable line each.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type HelpContribution,
  HelpSource,
  type HelpTopic,
} from "../fragments/system.workbench/src/api.js";
import {
  type AnyFragment,
  type Application,
  type ApplicationPlace,
  declaredContributions,
  type MenuItem,
  placeCommands,
  type SettingContribution,
  VIEW_TAGS,
} from "../packages/core.sdk/src/index.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");
const APPS = join(import.meta.dirname, "..", "apps");
/** Examples, and trials: not for people to work with. */
const LEFT_OUT = ["hello", "tally", "planner", "sandbox"].map((n) => `org.statewalker.${n}`);

/** The icons that the page draws by name: any other shows as a plain file. */
const DRAWN = (() => {
  const source = readFileSync(
    join(FRAGMENTS, "../packages/core.ui.view-shadcn/src/internal/components/icon.tsx"),
    "utf8",
  );
  const from = source.indexOf("const ICONS");
  const names = source.slice(from, source.indexOf("\n};", from)).matchAll(/^ {2}"?([\w-]+)"?:/gm);
  return new Set([...names].map((m) => m[1] as string));
})();

/** The commands that take something away, by their ids. */
const REMOVES =
  /^(remove|delete|erase|clear|forget|discard|drop|unmount|unpair|uninstall|unexpose|unshare|leave|empty|terminate|revoke)(-|$)|-(remove|delete)$/;
/** Those that do not ask in their own handler, and why that is right. */
const OTHERWISE: Record<string, string> = {
  "system.files/delete": "asks, under `refusing`",
  "system.files/delete-for-good": "asks, under `refusing`",
  "system.files/unmount": "asks, under `refusing`",
  "system.files/empty-trash": "asks, under `refusing`",
  "org.statewalker.fsm-process/terminate": "its view asks",
  "org.statewalker.git/remote-remove": "its view asks; the commits stay",
  "org.statewalker.reports/forget": "a failure's notice: nothing made is lost",
  "org.statewalker.scripts/delete-blob": "its view asks",
  "org.statewalker.scripts/erase-data": "its view asks",
};

interface Declared<T> {
  fragment: string;
  value: T;
}
interface DeclaredCommand {
  id: string;
  title?: string;
  description?: string;
  expose?: readonly string[];
  tags?: readonly string[];
  errors?: Record<string, unknown>;
  output?: { properties?: Record<string, unknown> };
  run?: unknown;
}

/** What the rules read. */
export interface Declarations {
  commands: Declared<DeclaredCommand>[];
  menus: Declared<MenuItem>[];
  settings: Declared<Pick<SettingContribution, "key" | "description">>[];
  topics: Declared<Pick<HelpTopic, "commands" | "views">>[];
  /** The places of the applications, with the application's folder, and those of the fragments that
   * are applications. */
  places: { app: string; place: ApplicationPlace }[];
}

export async function readDeclarations(): Promise<Declarations> {
  const d: Declarations = { commands: [], menus: [], settings: [], topics: [], places: [] };
  for (const fragment of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, fragment, "src", "index.ts");
    if (LEFT_OUT.includes(fragment) || !existsSync(entry)) continue;
    const module = (await import(/* @vite-ignore */ entry)) as { default: Partial<AnyFragment> };
    for (const place of module.default.application?.places ?? [])
      d.places.push({ app: fragment, place });
    for (const c of declaredContributions(module.default) ?? []) {
      // biome-ignore lint/suspicious/noExplicitAny: contributions of every kind
      const value = c as any;
      if (c.kind === "command") {
        d.commands.push({ fragment, value });
        for (const m of (value.menus ?? []) as MenuItem[])
          d.menus.push({ fragment, value: { ...m, command: value.id } });
      }
      if (c.kind === "menu") d.menus.push({ fragment, value });
      if (c.kind === "setting") d.settings.push({ fragment, value });
      if (c.kind === "adapter" && value.id === HelpSource.id) {
        const help: HelpContribution = await value.create({}).help();
        for (const topic of help.topics ?? []) d.topics.push({ fragment, value: topic });
      }
    }
  }
  for (const app of readdirSync(APPS)) {
    const entry = join(APPS, app, "application.ts");
    if (!existsSync(entry) || !readFileSync(entry, "utf8").includes("places")) continue;
    const module: Record<string, Partial<Application>> = await import(/* @vite-ignore */ entry);
    for (const value of Object.values(module))
      for (const place of value?.places ?? []) d.places.push({ app, place });
  }
  return d;
}

const full = (fragment: string, id: string) => (id.includes("/") ? id : `${fragment}/${id}`);
/** The views that people open: the items of the View menu, the pages of the settings, and what shows
 * a view from the File menu. */
const opened = (d: Declarations) =>
  d.menus.filter(
    ({ value: { menu, command } }) =>
      menu === "view" || menu === "settings" || (menu === "file" && /\/show(-|$)/.test(command)),
  );
const SMALL = new Set(
  "a an and as at by for from in into is it of on or the this to with".split(" "),
);

export const RULES: Record<string, (d: Declarations) => string[]> = {
  "a setting says what it does": (d) =>
    d.settings.filter((s) => !s.value.description).map((s) => full(s.fragment, s.value.key)),

  "a command that agents may run says what it does": (d) =>
    d.commands
      .filter((c) => c.value.expose?.some((e) => e === "agent" || e === "mcp"))
      .filter((c) => !c.value.description || c.value.description === c.value.title)
      .map((c) => c.value.id),

  "the help explains what the View menu opens": (d) => {
    const commands = new Set(
      d.topics.flatMap((t) => (t.value.commands ?? []).map((c) => full(t.fragment, c))),
    );
    // a page that names a view of the fragment is found from it by F1
    const byView = new Set(
      d.topics.flatMap((t) => (t.value.views ?? []).map((v) => full(t.fragment, v).split("/")[0])),
    );
    return opened(d)
      .filter((m) => !commands.has(m.value.command) && !byView.has(m.fragment))
      .map((m) => m.value.command);
  },

  "an icon that a menu names is drawn": (d) =>
    d.menus
      .filter(({ value: { icon } }) => icon && !icon.startsWith("asset:") && !DRAWN.has(icon))
      .map(({ value }) => `${value.command}: ${value.icon}`),

  "an icon of the View menu names one thing": (d) => {
    const by = new Map<string, Set<string>>();
    for (const { value } of opened(d))
      if (value.icon && !value.icon.startsWith("asset:"))
        by.set(value.icon, (by.get(value.icon) ?? new Set()).add(value.command));
    return [...by]
      .filter(([, commands]) => commands.size > 1)
      .map(([icon, commands]) => `${icon}: ${[...commands].sort().join(", ")}`);
  },

  // A question comes before anything is taken away (`confirmed`, `ask`), in the command's own handler,
  // whether it can come back (`offerUndo`) or not; or it is in `OTHERWISE`, with why.
  "a command asks before it removes something": (d) =>
    d.commands
      .filter(({ value: { id, run } }) => {
        const removes = REMOVES.test(id.slice(id.indexOf("/") + 1));
        return removes && !/\b(ask|confirmed)\)?\(/.test(String(run)) && !(id in OTHERWISE);
      })
      .map((c) => c.value.id),

  // An agent may call with no page open: the command says so, and how to go on.
  "a command that agents may run and that asks says when nobody is there to ask": (d) =>
    d.commands
      .filter(({ value: { expose } }) => expose?.some((e) => e === "agent" || e === "mcp"))
      .filter(({ value: { run } }) => /\bconfirmed\)?\(/.test(String(run)))
      .filter(({ value: { errors } }) => !errors?.["nobody-to-ask"])
      .map((c) => c.value.id),

  // (an item with arguments of its own does a part of what its command does)
  "a command has one name, its own title and in every menu": (d) => {
    const names = new Map(d.commands.map((c) => [c.value.id, new Set([c.value.title ?? ""])]));
    for (const { value } of d.menus) if (!value.args) names.get(value.command)?.add(value.title);
    return [...names]
      .filter(([, titles]) => titles.size > 1)
      .map(([id, titles]) => `${id}: ${[...titles].sort().join(" | ")}`);
  },

  // (the application leaves such a view out as it runs: nothing else tells)
  "a place of an application names commands that there are": (d) => {
    const ids = new Set(d.commands.map((c) => c.value.id));
    return d.places.flatMap(({ app, place }) =>
      place.views
        .flatMap(placeCommands)
        .filter((id) => !ids.has(id))
        .map((id) => `${app}, ${place.id}: ${id}`),
    );
  },

  "a command that opens a view says by a tag what the view is for": (d) => {
    const opens = new Set(
      d.menus.filter((m) => m.value.menu === "view").map((m) => m.value.command),
    );
    return (
      d.commands
        .filter(({ value }) => opens.has(value.id) && value.output?.properties?.surfaceId)
        // one of the shared words, and its subject's: a dotted tag names what a token may do
        .filter(
          ({ value: { tags = [] } }) =>
            VIEW_TAGS.filter((t) => tags.includes(t)).length !== 1 ||
            tags.some((t) => t.includes(".")),
        )
        .map(({ value }) => value.id)
    );
  },

  "a menu item is in Title Case": (d) =>
    d.menus
      .filter((m) =>
        m.value.title
          .split(/[\s:]+/)
          .some((w) => /^[a-z]/.test(w) && !SMALL.has(w.replace(/\W+$/, ""))),
      )
      .map((m) => `${m.value.command}: ${m.value.title}`),
};
