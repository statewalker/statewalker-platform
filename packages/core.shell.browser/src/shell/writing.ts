// Whether the person writes in a view now. A view that opens by itself meanwhile (a request another
// member's process makes) opens behind what they write in: in front, it would take what they type.

/** How long after the last letter someone still writes (ms). */
const PAUSE = 60_000;

let last = Number.NEGATIVE_INFINITY;
/** Told before the text changes: the editor of a page writes most letters itself, and no `input` follows
 * them. Enter in a field of one line is no text. */
const typed = (e: Event) => {
  const enter = /^insert(LineBreak|Paragraph)$/.test((e as InputEvent).inputType ?? "");
  if (!(enter && e.target instanceof HTMLInputElement)) last = Date.now();
};
/** What is done with a click, with Enter or with a shortcut may open a view, which then comes to the
 * front. A new line, or a pasted text, is told by the change that follows (`typed`). */
const acted = (e: Event) => {
  if (e instanceof KeyboardEvent && e.key !== "Enter" && !e.ctrlKey && !e.metaKey) return;
  last = Number.NEGATIVE_INFINITY;
};

const WRITES = ["beforeinput", "input"];

/** Listens to the page's keys, until the returned function is called. */
export function followWriting(): () => void {
  for (const type of WRITES) addEventListener(type, typed, true);
  for (const type of ["keydown", "pointerdown"]) addEventListener(type, acted, true);
  return () => {
    for (const type of WRITES) removeEventListener(type, typed, true);
    for (const type of ["keydown", "pointerdown"]) removeEventListener(type, acted, true);
  };
}

/** The panel of the dock the person writes in now. */
export function writtenIn(): string | undefined {
  if (Date.now() - last > PAUSE) return undefined;
  return document.activeElement?.closest<HTMLElement>("[data-panel][data-panel-id]")?.dataset
    .panelId;
}
