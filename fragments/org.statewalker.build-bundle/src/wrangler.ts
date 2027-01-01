// A Worker project's `wrangler.json` or `wrangler.jsonc`: JSON with comments and trailing commas.
// Which module it names as its Worker is the bundle's entry.

/** The names it is looked for, the first one there is read. */
export const WRANGLER_FILES = ["wrangler.json", "wrangler.jsonc"] as const;

/** What the text of the file holds; throws where it is no JSON object. */
export function parseWrangler(text: string): Record<string, unknown> {
  // a string is kept as it is; a comment, or a comma before a closing bracket, goes
  const json = text.replace(
    /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*[}\]])/g,
    (_, kept) => kept ?? "",
  );
  const value = JSON.parse(json) as unknown;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("It is not a JSON object");
  return value as Record<string, unknown>;
}

/** The module it names as the Worker, a path in the project ("src/worker.ts"). */
export function mainOf(config: Record<string, unknown>): string | undefined {
  const { main } = config;
  return typeof main === "string" && main ? main.replace(/^(?:\.\/)+/, "") : undefined;
}

/** The bundle of an entry in the output folder: its name with `.js`. */
export const bundleName = (entry: string): string =>
  `${(entry.split("/").pop() ?? entry).replace(/\.[cm]?[jt]sx?$/, "")}.js`;
