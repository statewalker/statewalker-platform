// The rules of tests/declaration-rules.test.ts: what the fragments' declarations say to a person or
// an agent, read as data. Each rule returns its offenders, one stable line each.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  type HelpContribution,
  HelpSource,
  type HelpTopic,
} from "../fragments/system.workbench/src/api.js";
import {
  declaredContributions,
  type MenuItem,
  type SettingContribution,
} from "../packages/core.sdk/src/index.js";

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");
/** Examples, and trials: not for people to work with. */
const LEFT_OUT = ["hello", "tally", "planner", "sandbox"].map((n) => `org.statewalker.${n}`);

interface Declared<T> {
  fragment: string;
  value: T;
}
interface DeclaredCommand {
  id: string;
  title?: string;
  description?: string;
  expose?: readonly string[];
}

/** What the rules read. */
export interface Declarations {
  commands: Declared<DeclaredCommand>[];
  menus: Declared<MenuItem>[];
  settings: Declared<Pick<SettingContribution, "key" | "description">>[];
  topics: Declared<Pick<HelpTopic, "commands" | "views">>[];
}

export async function readDeclarations(): Promise<Declarations> {
  const d: Declarations = { commands: [], menus: [], settings: [], topics: [] };
  for (const fragment of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, fragment, "src", "index.ts");
    if (LEFT_OUT.includes(fragment) || !existsSync(entry)) continue;
    const module = (await import(/* @vite-ignore */ entry)) as { default: object };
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
  return d;
}

const full = (fragment: string, id: string) => (id.includes("/") ? id : `${fragment}/${id}`);
/** The items of the View menu: the views that people open. */
const opened = (d: Declarations) => d.menus.filter((m) => m.value.menu === "view");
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

  "an icon of the View menu names one thing": (d) => {
    const by = new Map<string, Set<string>>();
    for (const { value } of opened(d))
      if (value.icon && !value.icon.startsWith("asset:"))
        by.set(value.icon, (by.get(value.icon) ?? new Set()).add(value.command));
    return [...by]
      .filter(([, commands]) => commands.size > 1)
      .map(([icon, commands]) => `${icon}: ${[...commands].sort().join(", ")}`);
  },

  // (an item with arguments of its own does a part of what its command does)
  "a command has one name, its own title and in every menu": (d) => {
    const names = new Map(d.commands.map((c) => [c.value.id, new Set([c.value.title ?? ""])]));
    for (const { value } of d.menus) if (!value.args) names.get(value.command)?.add(value.title);
    return [...names]
      .filter(([, titles]) => titles.size > 1)
      .map(([id, titles]) => `${id}: ${[...titles].sort().join(" | ")}`);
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
