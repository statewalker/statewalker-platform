// The class names, and the way to write a time, that the fragment's panels share.

export const TITLE = "px-2 pt-2 pb-1 font-medium text-muted-foreground";
export const ROW =
  "flex w-full cursor-pointer items-center gap-2 px-2 py-1 text-start hover:bg-accent";
export const TEXT = "whitespace-pre-wrap font-mono [overflow-wrap:anywhere]";

/** A time as the panels show it. */
export const timeOf = (at: number) =>
  new Date(at).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "short",
    timeStyle: "medium",
  });
