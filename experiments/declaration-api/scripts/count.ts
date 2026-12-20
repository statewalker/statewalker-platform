// Counts before and after (statewalker/statewalker-root#961, step 3): for hello and notes, today's
// fragment (fragments/<id> of the repository) against its rewrite (fragments/<id> here).
//   files     source files (src/, client/) and test files; the package's own files apart
//   lines     non-blank, non-comment lines of source
//   names     the platform's names the source uses: what it imports from the kernel, the shim,
//             system.l10n and system.workbench, and the members it reaches on the kernel's
//             objects (f., ctx., scope., kv., this.env., ...): a measure of the concepts an author
//             meets (the note lists them by hand too)
//   places    for each command, the sites it is declared at (its token, its handler, each menu
//             item apart from the handler) and the times its title is written
//
//   node scripts/count.ts [--json]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const here = new URL("..", import.meta.url).pathname;
const repo = new URL("../../..", import.meta.url).pathname;
const IDS = ["org.statewalker.hello", "org.statewalker.notes"];

const walk = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      })
    : [];

const code = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("//"));

const PLATFORM =
  /from "(@statewalker\/(core\.kernel[^"]*|system\.(l10n|workbench)\/api)|[./]*shim\/index\.ts)"/;

function namesOf(sources: string[]): string[] {
  const names = new Set<string>();
  for (const text of sources) {
    for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s*from\s*("[^"]+")/g)) {
      if (!PLATFORM.test(`from ${m[3]}`)) continue;
      for (const n of (m[2] ?? "").split(",")) {
        const name = n
          .replace(/\btype\b/, "")
          .trim()
          .split(/\s+as\s+/)[0];
        if (name) names.add(name);
      }
    }
    // members of the kernel's objects an author reaches
    for (const m of text.matchAll(
      /\b(f|ctx|scope|kv|link|workspace|views|step|this\.env|env|job)\.([a-zA-Z]+)\(/g,
    ))
      names.add(`${m[1]}.${m[2]}`);
    // a server method's context, destructured: ({ kv, emit, jobs, workflows })
    for (const m of text.matchAll(/:\s*(async\s*)?\(\{\s*([a-z, ]+)\s*\}(,|\))/g))
      for (const n of (m[2] ?? "").split(",")) if (n.trim()) names.add(`ctx.${n.trim()}`);
    if (/defineServer\(/.test(text)) names.add("defineServer");
    if (/extends WorkflowEntrypoint/.test(text)) names.add("WorkflowEntrypoint");
  }
  return [...names].sort();
}

function placesOf(
  sources: string[],
  api: string,
): Record<string, { sites: number; titles: number }> {
  const tokens = [...api.matchAll(/export const (\w+) = commandToken/g)].map((m) => m[1] as string);
  const all = sources.join("\n");
  const out: Record<string, { sites: number; titles: number }> = {};
  for (const t of tokens) {
    const handler = (all.match(new RegExp(`command\\(\\s*${t}\\b`, "g")) ?? []).length;
    const menus = (all.match(new RegExp(`menu\\(\\s*${t}\\b`, "g")) ?? []).length;
    // the handler's title (third argument today, `{ title }` in the rewrite), and each menu
    // item's own title (today every one; in the rewrite only those that differ)
    const titles =
      (all.match(new RegExp(`command\\(\\s*${t}\\b[\\s\\S]*?(\\n  \\),|\\n    \\),)`, "g")) ?? [])
        .map((block) => (/,\s*"[^"]+",?\s*\n\s*\),$|title: "/.test(block) ? 1 : 0))
        .reduce((a: number, b: number) => a + b, 0) +
      (all.match(new RegExp(`menu\\(\\s*${t}\\b[^)]*title:`, "g")) ?? []).length;
    out[t] = { sites: 1 + handler + menus, titles };
  }
  return out;
}

function count(folder: string) {
  const sources = [...walk(join(folder, "src")), ...walk(join(folder, "client"))].filter((f) =>
    /\.tsx?$/.test(f),
  );
  const tests = walk(join(folder, "tests")).filter((f) => /\.test\.tsx?$/.test(f));
  const pkg = ["package.json", "tsconfig.json", "tsdown.config.ts", "vitest.config.ts"].filter(
    (f) => existsSync(join(folder, f)),
  );
  const texts = sources.map((f) => readFileSync(f, "utf8"));
  const api = readFileSync(join(folder, "src/api.ts"), "utf8");
  const places = placesOf(texts, api);
  return {
    files: sources.map((f) => f.slice(folder.length + 1)).sort(),
    tests: tests.length,
    packageFiles: pkg,
    lines: Object.fromEntries(
      sources.map((f, i) => [f.slice(folder.length + 1), code(texts[i] ?? "").length]),
    ),
    totalLines: texts.reduce((n, t) => n + code(t).length, 0),
    testLines: tests.reduce((n, f) => n + code(readFileSync(f, "utf8")).length, 0),
    names: namesOf(texts),
    places,
  };
}

const result = Object.fromEntries(
  IDS.map((id) => [
    id,
    { before: count(join(repo, "fragments", id)), after: count(join(here, "fragments", id)) },
  ]),
);
if (process.argv.includes("--json")) console.log(JSON.stringify(result, null, 2));
else
  for (const [id, { before, after }] of Object.entries(result)) {
    console.log(`\n${id}`);
    const row = (label: string, b: unknown, a: unknown) =>
      console.log(`  ${label.padEnd(28)} ${String(b).padStart(6)} -> ${String(a).padEnd(6)}`);
    row("source files", before.files.length, after.files.length);
    row("source lines (code)", before.totalLines, after.totalLines);
    row("test files", before.tests, after.tests);
    row("platform names used", before.names.length, after.names.length);
    type P = Record<string, { sites: number; titles: number }>;
    const sum = (p: P, k: "sites" | "titles") => Object.values(p).reduce((a, b) => a + b[k], 0);
    const max = (p: P, k: "sites" | "titles") => Math.max(...Object.values(p).map((x) => x[k]));
    row("command declaration sites", sum(before.places, "sites"), sum(after.places, "sites"));
    row("  per command (max)", max(before.places, "sites"), max(after.places, "sites"));
    row("command titles written", sum(before.places, "titles"), sum(after.places, "titles"));
    row("  per command (max)", max(before.places, "titles"), max(after.places, "titles"));
    console.log(`  files before: ${before.files.join(", ")}`);
    console.log(`  files after:  ${after.files.join(", ")}`);
    console.log(`  lines before: ${JSON.stringify(before.lines)}`);
    console.log(`  lines after:  ${JSON.stringify(after.lines)}`);
    console.log(`  places before: ${JSON.stringify(before.places)}`);
    console.log(`  places after:  ${JSON.stringify(after.places)}`);
    const gone = before.names.filter((n) => !after.names.includes(n));
    const added = after.names.filter((n) => !before.names.includes(n));
    console.log(`  names gone:  ${gone.join(", ")}`);
    console.log(`  names added: ${added.join(", ")}`);
  }
