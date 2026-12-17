// The scripted stand-in of Draft, for runtimes where no agent CLI runs (the browser, the explorer)
// and for offline runs (`fsm-process run` without --agent). It plays the agent: a first summary,
// and a shorter one once a reviewer asked for it (the reason is in the prompt).
type Call = {
  prompt: string;
  files: { write(path: string, content: Iterable<Uint8Array>): Promise<void> };
};

export async function Draft(call: Call) {
  const shorter = /shorter/i.test(call.prompt);
  const text = shorter
    ? "The build broke for three days: a stale cache. The cache key now includes the lockfile.\n"
    : "The nightly build failed for three days because the cache key ignored the lockfile, so an\nold dependency was restored. Clearing the cache fixed it; the key now hashes the lockfile.\n";
  await call.files.write("/summary.md", [new TextEncoder().encode(text)]);
  return {
    outputs: { title: shorter ? "Short: why the build broke" : "Why the build broke" },
    summary: shorter ? "A shorter summary." : "A first summary.",
  };
}
