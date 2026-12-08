// A selector for the row of a URI (`[data-uri="..."]`), escaped with `CSS.escape` where the page
// has it (jsdom has not: quotes and backslashes escaped by hand there).

export function querySelectorOfUri(uri: string): string {
  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(uri)
      : uri.replace(/["\\]/g, "\\$&");
  return `[data-uri="${escaped}"]`;
}
