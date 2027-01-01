// Where a link of a page leads. It comes from data, so it leads to a web page, a mail address or a
// file of the same project, and nowhere else.

import { childUri, plainUri } from "@statewalker/core.sdk";

export type Place = { href: string } | { file: string };

/** The place of `link` on the page at `uri`; undefined for one that is not followed. */
export function placeOf(uri: string, link: string): Place | undefined {
  const text = link.trim();
  if (/^(https?:\/\/|mailto:)/i.test(text)) return URL.canParse(text) ? { href: text } : undefined;
  // another scheme (`javascript:`), or an address without one
  if (!text || /^[a-z][a-z0-9+.-]*:/i.test(text) || /^[/\\]{2}/.test(text)) return undefined;
  const [root = "", ...folders] = uri.slice("resource://".length).split("/");
  const names = text.startsWith("/") ? [] : folders.slice(0, -1).map(plainUri);
  for (const name of text.split("/")) {
    if (name === "..") {
      if (!names.length) return undefined; // out of the project
      names.pop();
    } else if (name && name !== ".") names.push(name);
  }
  return names.length ? { file: childUri(`resource://${root}`, names.join("/")) } : undefined;
}
