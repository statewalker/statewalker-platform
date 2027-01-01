// Brings a view of this page to the front from a client half: its column unfolds, and it is the one
// seen there. The keys stay where the person has them, unlike with a command they run.

const listeners = new Set<(view: string) => void>();

/** Brings the open view `view` to the front on this page. */
export function showView(view: string): void {
  for (const show of listeners) show(view);
}

/** The page hears which view is to come to the front; ends with what it answers. */
export function onShowView(show: (view: string) => void): () => void {
  listeners.add(show);
  return () => void listeners.delete(show);
}
