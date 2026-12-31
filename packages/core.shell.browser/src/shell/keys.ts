// The keys of the page: which key press a menu's or a tool's key is.

/** Does a keydown match "Ctrl+Shift+N", "F2", "Delete", "Ctrl+,"? (Ctrl is Cmd on a Mac.) A letter
 * is the one typed; its place on the keyboard counts only where none of a to z is typed there
 * (a Cyrillic keyboard, Alt on a Mac). */
export function matches(spec: string, e: KeyboardEvent): boolean {
  const parts = spec.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts.map((m) => m.toLowerCase()));
  if (mods.has("ctrl") !== (e.ctrlKey || e.metaKey)) return false;
  if (mods.has("alt") !== e.altKey) return false;
  if (mods.has("shift") !== e.shiftKey) return false;
  if (key.length === 1)
    return (
      e.key.toLowerCase() === key.toLowerCase() ||
      (!/^[a-z]$/i.test(e.key) && e.code === `Key${key.toUpperCase()}`) ||
      (key === "," && e.code === "Comma")
    );
  return e.key === key;
}

/** Whether a key press types nothing, for a text being written may hear it too: Alt and a letter, where
 * they give the letter itself (on a Mac they type a sign; AltGr is Ctrl and Alt). */
export const typesNothing = (e: KeyboardEvent) =>
  e.altKey && !e.ctrlKey && !e.metaKey && /^[a-z]$/i.test(e.key);

export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
