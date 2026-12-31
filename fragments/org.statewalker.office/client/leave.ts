// The way out of a document with the keyboard. The engine keeps every Tab for the text (a table's next
// cell), so whoever came into the document could never leave it. As in the code editor: Escape and
// then Tab goes on to what follows the document in the page, Shift+Tab to what is before it; and Tab
// goes on right away while nothing was typed since it came in with Tab.

import { useEffect, useRef } from "react";

const TABBABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[contenteditable='true']",
  "[tabindex]",
].join();

/** Gives the keys to what follows `box` in the page's order of Tab (or is before it); whether there
 * was something. */
export function focusBeside(box: HTMLElement, back: boolean): boolean {
  const all = [...box.ownerDocument.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (e) => e.tabIndex >= 0 && !box.contains(e) && !e.closest("[inert], [hidden]") && isDrawn(e),
  );
  const after = all.filter(
    (e) => box.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const before = all.filter(
    (e) => box.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING,
  );
  const next = back ? (before.at(-1) ?? all.at(-1)) : (after[0] ?? all[0]);
  next?.focus();
  return !!next;
}
const isDrawn = (e: HTMLElement) => !e.checkVisibility || e.checkVisibility();

/** Hears the keys that come to a document's `box`, on their way down; `true`: the key was taken. */
export function leaving() {
  /** Whether the next Tab leaves. */
  let leaves = false;
  return {
    /** The keys came into the document: with Tab, the next one goes on. */
    came(byTab: boolean) {
      leaves = byTab;
    },
    key(
      e: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "altKey" | "metaKey">,
      box: HTMLElement,
    ) {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return false;
      if (e.key === "Tab" && leaves && !e.ctrlKey && !e.altKey && !e.metaKey)
        return focusBeside(box, e.shiftKey);
      leaves = e.key === "Escape";
      return false;
    },
  };
}

/** The last key pressed in the page, "" after a click: how the keys came to where they are. */
export function useLastKey() {
  const last = useRef("");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      last.current = e.key;
    };
    const click = () => {
      last.current = "";
    };
    addEventListener("keydown", key, true);
    addEventListener("pointerdown", click, true);
    return () => {
      removeEventListener("keydown", key, true);
      removeEventListener("pointerdown", click, true);
    };
  }, []);
  return last;
}
