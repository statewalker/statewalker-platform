// DocSection's scripted stand-ins. Draft fails the first time it writes the command reference
// (a person then retries it: the retry's reason is in the prompt) and writes one tutorial with a
// broken link until the review sends it back (with a `reason`).

import { DEMO_SOURCES, demoNotes, demoPage, FLAKY_SECTION } from "../lib/demo.ts";
import type { Section } from "../lib/section.ts";

type Call = {
  prompt: string;
  inputs: Record<string, unknown>;
  files: { write(path: string, content: Iterable<Uint8Array>): Promise<void> };
};

export function Gather(call: Call) {
  const section = call.inputs.section as Section;
  return {
    outputs: { notes: demoNotes(section), sources: DEMO_SOURCES },
    summary: `Read ${DEMO_SOURCES.length} files.`,
  };
}

export async function Draft(call: Call) {
  const section = call.inputs.section as Section;
  const retried = call.prompt.includes("## How the previous visit ended");
  if (section.id === FLAKY_SECTION && !retried) {
    throw new Error("the agent stopped before writing section.md (a scripted failure)");
  }
  const contents = call.inputs.contents as { id: string; title: string }[];
  const text = demoPage(section, contents, typeof call.inputs.reason === "string");
  await call.files.write("/section.md", [new TextEncoder().encode(text)]);
  return { outputs: {}, summary: `Wrote ${section.title}.` };
}
