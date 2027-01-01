// What the repository's fragments add to the help (`HelpSource`): every page is in a declared group,
// names views, commands and pages that exist, and is translated in each language its fragment is in.
// What it says of the menus is there: "File › New › Add a Web Page…" is an entry, in every language.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  ANY_EDITOR,
  type HelpContribution,
  HelpSource,
} from "../fragments/system.workbench/src/api.js";
import { declaredContributions } from "../packages/core.sdk/src/index.js";

const LANGUAGES = ["de", "fr", "ru"];
const BAR: Record<string, string> = { file: "File", edit: "Edit", view: "View", help: "Help" };

const FRAGMENTS = join(import.meta.dirname, "..", "fragments");

interface Found {
  folder: string;
  source: string;
  help: HelpContribution;
}

test("the help pages are whole, name what exists, and are translated", {
  timeout: 60_000,
}, async () => {
  const views = new Set<string>([ANY_EDITOR]);
  const commands = new Set<string>();
  const found: Found[] = [];
  for (const folder of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, folder, "src", "index.ts");
    if (!existsSync(entry)) continue;
    const fragment = (
      (await import(/* @vite-ignore */ entry)) as {
        default: { id: string; contributes?: unknown };
      }
    ).default;
    for (const c of declaredContributions(fragment) ?? []) {
      // biome-ignore lint/suspicious/noExplicitAny: contributions of every kind
      const any = c as any;
      if (c.kind === "viewType") views.add(any.type);
      if (c.kind === "command") commands.add(any.id);
      if (c.kind === "adapter" && any.id === HelpSource.id)
        found.push({ folder, source: fragment.id, help: await any.create({}).help() });
    }
  }
  const from = found.map((f) => f.source);
  for (const id of [
    "system.help",
    "system.explorer",
    "org.statewalker.office",
    "org.statewalker.doc-versions",
    "org.statewalker.notes",
  ])
    expect(from).toContain(id);

  const wrong: string[] = [];
  const full = (source: string, id: string) => (id.includes("/") ? id : `${source}/${id}`);
  const groups = new Set(found.flatMap((f) => (f.help.groups ?? []).map((g) => g.id)));
  const pages = new Set(
    found.flatMap((f) => (f.help.topics ?? []).map((o) => full(f.source, o.id))),
  );
  for (const { folder, source, help } of found) {
    const keys: string[] = (help.groups ?? []).map((g) => `help.groups.${g.id}`);
    for (const o of help.topics ?? []) {
      const at = `${source}/${o.id}`;
      if (!groups.has(o.group)) wrong.push(`${at}: no group ${o.group}`);
      for (const v of o.views ?? []) if (!views.has(v)) wrong.push(`${at}: no view ${v}`);
      for (const c of o.commands ?? []) if (!commands.has(c)) wrong.push(`${at}: no command ${c}`);
      const links = [...o.text.matchAll(/\]\(help:([^)]+)\)/g)].map((m) => m[1] as string);
      for (const p of [...(o.related ?? []), ...links])
        if (!pages.has(full(source, p))) wrong.push(`${at}: no page ${p}`);
      keys.push(`help.${o.id}.title`, `help.${o.id}.text`);
      if (o.keywords?.length) keys.push(`help.${o.id}.keywords`);
    }
    for (const o of help.terms ?? []) {
      keys.push(`help.terms.${o.id}.term`, `help.terms.${o.id}.definition`);
      if (o.synonyms?.length) keys.push(`help.terms.${o.id}.synonyms`);
    }
    const texts = join(FRAGMENTS, folder, "src", "l10n");
    for (const file of existsSync(texts) ? readdirSync(texts) : []) {
      if (!file.endsWith(".json")) continue;
      const given = JSON.parse(readFileSync(join(texts, file), "utf8")) as Record<string, string>;
      for (const key of keys)
        if (!given[key]?.trim()) wrong.push(`${source}: ${file} has no ${key}`);
      for (const key of Object.keys(given))
        if (key.startsWith("help.") && !keys.includes(key))
          wrong.push(`${source}: ${file} translates ${key}, which is gone`);
    }
  }
  expect(wrong).toEqual([]);
});

test("the ways through the menus that the help tells lead to an entry", {
  timeout: 60_000,
}, async () => {
  const texts = (folder: string, language: string): Record<string, string> => {
    const file = join(FRAGMENTS, folder, "src", "l10n", `${language}.json`);
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  };
  const all: { folder: string; help: HelpContribution[] }[] = [];
  /** What may follow a menu's title, by language and menu: its entries and its submenus. */
  const entries = new Map<string, Set<string>>();
  const submenus = new Map<string, Set<string>>();
  const add = (to: typeof entries, key: string, title: string | undefined) => {
    const bare = title?.replace(/…$/, "");
    if (bare) to.set(key, (to.get(key) ?? new Set()).add(bare));
  };
  for (const folder of readdirSync(FRAGMENTS)) {
    const entry = join(FRAGMENTS, folder, "src", "index.ts");
    if (!existsSync(entry)) continue;
    const { default: fragment } = (await import(/* @vite-ignore */ entry)) as { default: object };
    const help: HelpContribution[] = [];
    for (const c of declaredContributions(fragment) ?? []) {
      // biome-ignore lint/suspicious/noExplicitAny: contributions of every kind
      const any = c as any;
      if (c.kind === "adapter" && any.id === HelpSource.id) help.push(await any.create({}).help());
      const own = c.kind === "menu" ? [any] : c.kind === "command" ? (any.menus ?? []) : [];
      for (const language of ["en", ...LANGUAGES]) {
        const given = language === "en" ? {} : texts(folder, language);
        for (const item of own) {
          const command = item.command ?? any.id;
          const title = given[`menus.${item.menu}.${command}`] ?? item.title ?? any.title;
          add(entries, `${language} ${item.menu}`, title);
        }
        if (c.kind === "menuGroup" && any.submenu)
          add(
            submenus,
            `${language} ${any.menu}`,
            given[`menuGroups.${any.menu}.${any.id}`] ?? any.title,
          );
      }
    }
    if (help.length) all.push({ folder, help });
  }
  const bars = (language: string) => {
    const given = language === "en" ? {} : texts("system.workbench", language);
    return Object.entries(BAR).map(([id, title]) => ({
      id,
      title: given[`menus.${id}.title`] ?? title,
    }));
  };
  const begins = (text: string, title: string) =>
    text.startsWith(title) && !/^[\p{L}\p{N}]/u.test(text.slice(title.length));
  const wrong: string[] = [];
  let ways = 0;
  for (const { folder, help } of all)
    for (const language of ["en", ...LANGUAGES]) {
      const given =
        language === "en"
          ? help.flatMap((h) => (h.topics ?? []).map((o) => [o.id, o.text] as const))
          : Object.entries(texts(folder, language)).filter(([key]) => /^help\..*\.text$/.test(key));
      for (const [key, text] of given)
        for (const { id, title } of bars(language)) {
          const plain = text.replaceAll("**", "");
          for (const part of plain
            .split(new RegExp(`(?<![\\p{L}\\p{N}]|› )${title}\\s›\\s`, "u"))
            .slice(1)) {
            ways++;
            let rest = part;
            for (const group of submenus.get(`${language} ${id}`) ?? [])
              if (new RegExp(`^${group}…?\\s›\\s`).test(rest)) rest = rest.replace(/^[^›]*›\s/, "");
            if (![...(entries.get(`${language} ${id}`) ?? [])].some((e) => begins(rest, e)))
              wrong.push(`${folder} ${language} ${key}: ${title} › ${part.slice(0, 50)}`);
          }
        }
    }
  expect(ways).toBeGreaterThan(50);
  expect(wrong).toEqual([]);
});
