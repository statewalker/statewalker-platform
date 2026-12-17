// DocSite's scripted stand-ins, for runtimes where no agent CLI runs (the browser, the explorer,
// CI) and for offline runs: a fixed table of contents, an overview linking every page, and a
// review that sends back the pages with broken links.
import { DEMO_INVENTORY, DEMO_TOC, demoOverview, demoReview } from "../lib/demo.ts";

type Call = {
  inputs: Record<string, unknown>;
  files: { write(path: string, content: Iterable<Uint8Array>): Promise<void> };
};
const bytes = (text: string) => [new TextEncoder().encode(text)];

export function Plan() {
  return {
    outputs: { toc: DEMO_TOC, inventory: DEMO_INVENTORY },
    summary: `A table of contents of ${DEMO_TOC.length} sections.`,
  };
}

export async function Overview(call: Call) {
  const pages = (call.inputs.pages as { id: string; title: string }[] | undefined) ?? [];
  await call.files.write("/site/index.md", bytes(demoOverview(String(call.inputs.project), pages)));
  return { outputs: {}, summary: "The overview links every page." };
}

export function Review(call: Call) {
  const links = call.inputs.links as { broken?: { page: string; link: string; why: string }[] };
  const { review, sendBack } = demoReview(links?.broken ?? []);
  return {
    outputs: { review, sendBack },
    summary: sendBack.length ? `${sendBack.length} section(s) sent back.` : "Coherent.",
  };
}
