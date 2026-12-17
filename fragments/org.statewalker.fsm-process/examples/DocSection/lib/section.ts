// What DocSection's handlers share: the section's shape, its check, and where it is shared.

export type Section = { id: string; title: string; topic: string; prompt: string };

/** The files a section cites in its `## Sources` list. */
export function sourcesOf(text: string): string[] {
  const at = text.search(/^##\s+Sources\s*$/m);
  if (at < 0) return [];
  const out: string[] = [];
  for (const line of text.slice(at).split("\n").slice(1)) {
    if (/^#{1,2}\s/.test(line)) break;
    const m = /^\s*[-*]\s+`([^`]+)`/.exec(line);
    if (m) out.push(m[1].replace(/^\.\//, ""));
  }
  return out;
}

/** What is wrong with a draft's shape: its title, its length, its sources. */
export function problemsOf(section: Section, text: string): string[] {
  const problems: string[] = [];
  const first = text.split("\n", 1)[0].trim();
  if (first !== `# ${section.title}`) {
    problems.push(`The first line must be "# ${section.title}", not "${first.slice(0, 80)}".`);
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 150) problems.push(`The section has ${words} words; write at least 300.`);
  if (words > 1500) problems.push(`The section has ${words} words; keep it under 700.`);
  if (!sourcesOf(text).length) problems.push("The section must end with a `## Sources` list.");
  return problems;
}

export const sharedPath = (id: string, ext: "md" | "json") => `sections/${id}.${ext}`;
