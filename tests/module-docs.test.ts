// Every package, fragment and application has a README in one template (docs/module-readme.md,
// statewalker/statewalker-root#895): its title, one paragraph that says what it is for and stands
// alone (the site's description of its page), then Provides, Requires, Use (with an example), Test
// and Layer, in that order. A fragment's and an application's provides-list and every module's
// layer are read from the code (scripts/module-docs.ts, `pnpm run docs`), and must be current.
// A package's README also has an Architecture section. The README of a published module and the
// pages of docs/reference/ describe the code as it is: no ADR, ticket or pull request.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { begin, end, listModules, readmes, SECTIONS } from "../scripts/module-docs.js";

const ROOT = resolve(import.meta.dirname, "..");
const ALL = listModules(ROOT).filter((m) => m.kind !== "sidecar");

/** A README's sections: heading -> its lines. */
function sectionsOf(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string[] | undefined;
  let fenced = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    if (!fenced && line.startsWith("## ")) {
      current = [];
      out.set(line.slice(3).trim(), current);
    } else current?.push(line);
  }
  return out;
}

/** The paragraph under the title, or why there is none. */
function leadOf(text: string): string | Error {
  const lines = text.split("\n");
  if (!lines[0]?.startsWith("# ")) return new Error("no title on the first line");
  const rest = lines.slice(1);
  const from = rest.findIndex((l) => l.trim() !== "");
  if (from < 0) return new Error("nothing under the title");
  const to = rest.findIndex((l, i) => i > from && l.trim() === "");
  const lead = rest.slice(from, to < 0 ? undefined : to).join(" ");
  if (/^(#|-|\*|>|```|\||<|!\[|\d+\.)/.test(lead))
    return new Error(`the first block under the title is not a paragraph: "${lead.slice(0, 40)}"`);
  if (!/[.!?)]$/.test(lead.trim())) return new Error("the first paragraph does not end a sentence");
  return lead;
}

/** What a README for its readers leaves out: decision records, tickets, pull requests, research. */
const INTERNAL = [
  /\bADRs?\b/,
  /(?:^|[\s(,;:/\w-])#\d+\b/,
  /\/(?:issues|pull)\/\d+/,
  /\bresearch \d+/i,
  /\/adr\//,
];

/** The lines of a text that refer to the project's internal records, outside code blocks. */
function internalIn(text: string): string[] {
  let fenced = false;
  return text.split("\n").flatMap((line, i) => {
    if (line.startsWith("```")) fenced = !fenced;
    return !fenced && INTERNAL.some((r) => r.test(line)) ? [`${i + 1}: ${line.slice(0, 80)}`] : [];
  });
}

const isPublished = (dir: string) =>
  JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")).private !== true;

describe("module READMEs (docs/module-readme.md)", () => {
  it("finds the packages, fragments and applications", () => {
    for (const kind of ["library", "fragment", "app"])
      expect(ALL.filter((m) => m.kind === kind).length).toBeGreaterThan(5);
  });

  it("every module has a README with its title and a first paragraph that stands alone", () => {
    const wrong = ALL.flatMap((m) => {
      const path = join(ROOT, m.dir, "README.md");
      if (!existsSync(path)) return [`${m.dir}: no README.md`];
      const lead = leadOf(readFileSync(path, "utf8"));
      return lead instanceof Error ? [`${m.dir}: ${lead.message}`] : [];
    });
    expect(wrong).toEqual([]);
  });

  it("every README has the template's sections, in order", () => {
    const wrong = ALL.flatMap((m) => {
      const path = join(ROOT, m.dir, "README.md");
      if (!existsSync(path)) return [];
      const headings = [...sectionsOf(readFileSync(path, "utf8")).keys()];
      const at = SECTIONS.map((s) => headings.indexOf(s));
      const missing = SECTIONS.filter((_, i) => at[i] === -1).map((s) => `no "## ${s}"`);
      const present = at.filter((i) => i !== -1);
      const order = present.some((v, i) => i > 0 && v < (present[i - 1] ?? 0))
        ? ["sections out of order"]
        : [];
      return [...missing, ...order].map((e) => `${m.dir}: ${e}`);
    });
    expect(wrong).toEqual([]);
  });

  it('every "## Use" shows an example (a code block)', () => {
    const wrong = ALL.filter((m) => {
      const path = join(ROOT, m.dir, "README.md");
      if (!existsSync(path)) return false;
      const use = sectionsOf(readFileSync(path, "utf8")).get("Use") ?? [];
      return !use.some((l) => l.startsWith("```"));
    }).map((m) => m.dir);
    expect(wrong).toEqual([]);
  });

  it("every package's README has an Architecture section, between Use and Test", () => {
    const wrong = ALL.filter((m) => m.kind === "library").flatMap((m) => {
      const headings = [...sectionsOf(readFileSync(join(ROOT, m.dir, "README.md"), "utf8")).keys()];
      const at = headings.indexOf("Architecture");
      return at > headings.indexOf("Use") && at < headings.indexOf("Test") ? [] : [m.dir];
    });
    expect(wrong).toEqual([]);
  });

  it("a published module's README and the reference pages name no ADR, ticket or pull request", () => {
    expect(
      internalIn("a (statewalker/statewalker-root#895), #12\nADR x\n[a](#anchor)"),
    ).toHaveLength(2);
    const published = ALL.filter((m) => isPublished(m.dir)).map((m) => join(m.dir, "README.md"));
    expect(published.length).toBeGreaterThan(10);
    const pages = readdirSync(join(ROOT, "docs/reference")).map((f) => join("docs/reference", f));
    const wrong = [...published, ...pages].flatMap((path) =>
      internalIn(readFileSync(join(ROOT, path), "utf8")).map((l) => `${path}:${l}`),
    );
    expect(wrong).toEqual([]);
  });

  it("the generated parts sit in their sections: a fragment's and an application's provides, every module's layer", () => {
    const wrong = ALL.flatMap((m) => {
      const path = join(ROOT, m.dir, "README.md");
      if (!existsSync(path)) return [];
      const sections = sectionsOf(readFileSync(path, "utf8"));
      const has = (section: string, part: string) => {
        const lines = sections.get(section) ?? [];
        return lines.includes(begin(part)) && lines.includes(end(part));
      };
      const errors: string[] = [];
      if (!has("Layer", "layer")) errors.push(`no layer part in "## Layer"`);
      if ((m.kind === "fragment" || m.kind === "app") && !has("Provides", "provides"))
        errors.push(`no provides part in "## Provides"`);
      return errors.map((e) => `${m.dir}: ${e}`);
    });
    expect(wrong).toEqual([]);
  });

  it("the generated parts are current (pnpm run docs)", async () => {
    const stale = [...(await readmes(ROOT))]
      .filter(([, { now, want }]) => now !== want)
      .map(([path]) => path.slice(ROOT.length + 1));
    expect(stale).toEqual([]);
  }, 120_000);
});
