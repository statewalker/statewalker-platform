// docs/use-cases.md is what people come to do, to validate the fragments and the applications:
// every fragment of the kitchen sink is in a use case, and it names no fragment, command, use case
// or application that does not exist. The table of fragments and their use cases is made from it:
// UPDATE_USE_CASES=1 writes it.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DOC = join(ROOT, "docs", "use-cases.md");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const text = readFileSync(DOC, "utf8");
const cases = text
  .split(/^#### /m)
  .slice(1)
  .map((part) => ({
    id: part.slice(0, part.indexOf(".")),
    title: part.slice(part.indexOf(".") + 2, part.indexOf(" (")),
    fragments: [...(part.match(/^Fragments: (.*)$/m)?.[1] ?? "").matchAll(/`([^`]+)`/g)].map(
      (m) => m[1] as string,
    ),
  }));

/** The fragments the application's README lists, generated from its code (`pnpm run docs`). */
const used = [
  ...(read("apps/kitchen-sink/README.md").match(/^\*\*Fragments:\*\* .*$/m)?.[0] ?? "").matchAll(
    /`([^`]+)`/g,
  ),
].map((m) => m[1] as string);

describe("docs/use-cases.md", () => {
  it("has a use case for every fragment of the kitchen sink", () => {
    expect(used.length).toBeGreaterThan(40);
    const covered = new Set(cases.flatMap((c) => c.fragments));
    expect(used.filter((id) => !covered.has(id))).toEqual([]);
  });

  it("names fragments, commands, use cases and applications that exist", () => {
    const wrong: string[] = [];
    for (const { id, fragments } of cases)
      if (fragments.length === 0) wrong.push(`${id} names no fragment`);
    for (const [, name] of text.matchAll(/`((?:system|org\.statewalker)\.[a-z0-9./-]+)`/g)) {
      const [fragment, command] = (name as string).split("/");
      const readme = `fragments/${fragment}/README.md`;
      if (!existsSync(join(ROOT, readme))) wrong.push(`${fragment} is no fragment`);
      else if (command && !read(readme).includes(`| \`${command}\` |`))
        wrong.push(`${name} is no command`);
    }
    const ids = new Set(cases.map((c) => c.id));
    expect(ids.size).toBe(cases.length);
    for (const [row] of text.matchAll(/^\| \*\*[A-Z]\*\* \|.*$/gm)) {
      const cells = row.split(" | ");
      for (const id of cells[2]?.split(", ") ?? [])
        if (!ids.has(id)) wrong.push(`${id} is no use case`);
      for (const [, app] of (cells[4] ?? "").matchAll(/`([^`]+)`/g))
        if (!existsSync(join(ROOT, "apps", app as string))) wrong.push(`${app} is no application`);
    }
    expect(wrong).toEqual([]);
  });

  it("has its table of fragments", () => {
    const rows = [...new Set(cases.flatMap((c) => c.fragments))].sort().map((fragment) => {
      const ids = cases.filter((c) => c.fragments.includes(fragment)).map((c) => c.id);
      return `| [\`${fragment}\`](../fragments/${fragment}) | ${ids.join(", ")} |`;
    });
    const table = ["| Fragment | Use cases |", "| --- | --- |", ...rows].join("\n");
    const updated = text.replace(
      /(<!-- coverage:begin .*? -->\n)[\s\S]*?(<!-- coverage:end -->)/,
      (_, begin, end) => `${begin}${table}\n${end}`,
    );
    if (process.env.UPDATE_USE_CASES) writeFileSync(DOC, updated);
    else expect(text, "run UPDATE_USE_CASES=1 pnpm run test:repo use-cases").toBe(updated);
  });
});
