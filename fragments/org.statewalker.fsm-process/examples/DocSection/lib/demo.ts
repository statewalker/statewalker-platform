// The scripted stand-ins' material (scripted/ and DocSite's examples/agent.json): notes and a
// page for any section, from its title. Two sections misbehave on purpose, to show recovery:
// `commands` fails its first draft (the agent "crashes"; a person retries it), and
// `tutorial-first-repo` links a heading the command reference lacks until the review sends it back.
import type { Section } from "./section.ts";

export const FLAKY_SECTION = "commands";
export const BROKEN_LINK_SECTION = "tutorial-first-repo";
export const DEMO_SOURCES = ["README.md", "ARCHITECTURE.md"];

export const demoNotes = (section: Section) =>
  `- Notes for ${section.id}: ${section.title} rests on README.md and ARCHITECTURE.md.\n`;

/** The page of `section`; `revised` once the review sent it back. */
export function demoPage(
  section: Section,
  contents: { id: string; title: string }[],
  revised: boolean,
): string {
  const at = contents.findIndex((c) => c.id === section.id);
  const next = contents[(at + 1) % contents.length];
  const filler = (topic: string) =>
    Array.from(
      { length: 6 },
      (_, i) =>
        `${i ? "It" : `This page, about ${topic},`} describes one part of the library in plain words, with the commands and files a reader needs, and points to the pages that go deeper.`,
    ).join(" ");
  const link =
    section.id === BROKEN_LINK_SECTION && !revised
      ? "[the command reference](commands.md#options)"
      : "[the command reference](commands.md)";
  return [
    `# ${section.title}`,
    "",
    filler(section.topic),
    "",
    "## In practice",
    "",
    filler("practice"),
    "",
    `See ${link} for every option, and [${next.title}](${next.id}.md) next.`,
    "",
    "## Sources",
    "",
    ...DEMO_SOURCES.map((s) => `- \`${s}\``),
    "",
  ].join("\n");
}
