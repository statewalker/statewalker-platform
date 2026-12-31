// The frame that shows one cell's result (src/assets/cell.html). The frame the cells run in
// (./run.ts), of the same origin and beside this one in the page, puts the result here; this one
// tells the page how high it is.

import { addressed, notePage, type Running } from "./protocol.js";
import { styles } from "./styles.js";

const { page, run, cell } = addressed(location.hash);

/** The running frame's cells, once it has started. */
function running(): Running | undefined {
  try {
    // its wall stands beside this one's, by its name; it is the one frame in it
    const walls = notePage().frames as unknown as Record<string, Window | undefined>;
    return (walls[run]?.frames[0] as { cells?: Running } | undefined)?.cells;
  } catch {
    // still on its first, empty page, which is of another origin
    return undefined;
  }
}

if (page && window.parent !== window) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: styles }));
  const attach = () => {
    const cells = running();
    if (cells) cells.show(cell, document.body);
    else setTimeout(attach, 30);
  };
  attach();
  new ResizeObserver(() =>
    notePage().postMessage(
      { type: "height", height: Math.ceil(document.body.getBoundingClientRect().height) },
      page,
    ),
  ).observe(document.body);
  document.addEventListener("click", (event) => {
    const own =
      "a, button, input, select, textarea, label, summary, video, audio, [contenteditable]";
    if (!event.isTrusted || !getSelection()?.isCollapsed) return;
    if (event.target instanceof Element && event.target.closest(own)) return;
    notePage().postMessage({ type: "pressed" }, page);
  });
}
