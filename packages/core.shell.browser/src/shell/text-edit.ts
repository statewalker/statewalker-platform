// Cut, Copy, Paste and Delete of the Edit menu while a text is written: they act on its selection,
// as their keys do there. Opening the menu takes the keys from the text, so the text last written in
// is kept, until the person works in something else.

import { isEditor } from "@statewalker/system.workbench/api";
import { typing } from "./keys.js";
import { pageTabs } from "./page-tabs.js";
import { panelAt } from "./tools.js";

/** The menus and the dialogs: what has the keys only while something is chosen in it. */
const PASSING = '[role="menubar"], [role="menu"], [role="dialog"], [role="alertdialog"]';

let text: HTMLElement | undefined;
const listeners = new Set<() => void>();
const heard = (e: FocusEvent) => {
  const at = e.target;
  if (!(at instanceof HTMLElement) || at.closest(PASSING)) return;
  const panel = panelAt(at);
  const next = typing(at) && panel && isEditor(pageTabs.surfaceOf(panel)) ? at : undefined;
  if (next === text) return;
  text = next;
  for (const listener of [...listeners]) listener();
};

/** The text of a file last written in, while nothing else took the keys. */
export const textStore = {
  subscribe(listener: () => void) {
    if (!listeners.size) addEventListener("focusin", heard);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) removeEventListener("focusin", heard);
    };
  },
  get: () => (text?.isConnected ? text : undefined),
};

/** What the entries do, on the text `at`. */
export type TextEdit = "cut" | "copy" | "paste" | "delete";

/** Runs one of them on `at` once the menu gave the keys up. */
export function editText(at: HTMLElement, what: TextEdit, tries = 20): void {
  setTimeout(() => {
    // it gives them to its own button as it closes
    if (tries && document.querySelector('[role="menu"]')) return editText(at, what, tries - 1);
    at.focus({ preventScroll: true });
    if (what === "paste") return void paste(at);
    if (what !== "delete") return void document.execCommand(what);
    const key = { key: "Delete", code: "Delete", keyCode: 46, bubbles: true, cancelable: true };
    // an editor with keys of its own takes it, a plain field does not
    if (at.dispatchEvent(new KeyboardEvent("keydown", key))) document.execCommand("delete");
  }, 30);
}

/** The browser may ask the person whether the page may read the clipboard. */
async function paste(at: HTMLElement) {
  const clipboardData = new DataTransfer();
  try {
    clipboardData.setData("text/plain", await navigator.clipboard.readText());
  } catch {
    return; // refused: Ctrl+V needs no leave
  }
  const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
  if (at.dispatchEvent(event))
    document.execCommand("insertText", false, clipboardData.getData("text/plain"));
}
