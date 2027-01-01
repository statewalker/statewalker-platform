// The stylesheet of an engine, which the page's build puts beside its chunks.

const loaded = new Map<string, Promise<unknown>>();

/** Puts the stylesheet `href` into the page once; done when it is in force. */
export function loadStyles(href: string): Promise<unknown> {
  const known = loaded.get(href);
  if (known) return known;
  const done = new Promise((done) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = link.onerror = done;
    document.head.append(link);
  });
  loaded.set(href, done);
  return done;
}
