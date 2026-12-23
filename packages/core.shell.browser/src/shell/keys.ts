// The keys of the page: which key press a menu's or a tool's key is.

/** Does a keydown match "Ctrl+Shift+N", "F2", "Delete", "Ctrl+,"? (Ctrl is Cmd on a Mac.) */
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
      e.code === `Key${key.toUpperCase()}` ||
      (key === "," && e.code === "Comma")
    );
  return e.key === key;
}

export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
