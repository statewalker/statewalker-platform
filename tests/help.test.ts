// What the repository's fragments add to the help (`HelpSource`): every page is in a declared group,
// names views, commands and pages that exist, and is translated in each language its fragment is in.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  ANY_EDITOR,
  type HelpContribution,
  HelpSource,
} from "../fragments/system.workbench/src/api.js";
import { declaredContributions } from "../packages/core.sdk/src/index.js";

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
