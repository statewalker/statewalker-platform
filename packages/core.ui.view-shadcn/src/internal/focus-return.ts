// Where the keys go when a dialog closes: back to what had them before it opened. Radix gives them to
// the dialog's own trigger alone, and most dialogs here have none (a command opens them), so the keys
// would go nowhere and the person would start again at the top of the page.

import * as React from "react";

/** What had the keys, then each element around it, the nearest first. */
function around(element: Element | null): HTMLElement[] {
  const all: HTMLElement[] = [];
  for (let at = element; at && at !== document.body; at = at.parentElement)
    if (at instanceof HTMLElement) all.push(at);
  return all;
}

/** Gives the keys to the first of `places` still on the page that takes them. */
function give(places: HTMLElement[]) {
  for (const place of places) {
    if (!place.isConnected) continue;
    place.focus({ preventScroll: true });
    if (document.activeElement === place) return;
  }
}

/** What had the keys before a dialog opened. */
type Before = { places: HTMLElement[] };

/** Put in a dialog's content: it remembers what has the keys as the content is first drawn, before
 * a field in it takes them. */
export function RememberFocus({ before }: { before: Before }): null {
  React.useState(() => {
    before.places = around(document.activeElement);
  });
  return null;
}

/** `onCloseAutoFocus` of a dialog's content, giving the keys back; the one given runs first, and
 * says itself where the keys go when it prevents the event. */
export function useFocusReturn(onCloseAutoFocus?: (event: Event) => void) {
  const [before] = React.useState<Before>(() => ({ places: [] }));
  return {
    before,
    onCloseAutoFocus(event: Event) {
      onCloseAutoFocus?.(event);
      if (event.defaultPrevented) return;
      // with nothing to go back to, a trigger takes them, as Radix does
      if (!before.places.some((place) => place.isConnected)) return;
      event.preventDefault();
      // whoever took the keys as the dialog closed keeps them
      if (document.activeElement && document.activeElement !== document.body) return;
      give(before.places);
    },
  };
}
