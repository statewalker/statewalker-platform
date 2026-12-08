/** Why the workbench refused a request. */
export type WorkbenchErrorKind =
  | "unknown-view"
  | "no-component"
  | "no-commands"
  | "unknown-dialog"
  | "unknown-notification"
  | "unknown-surface"
  | "not-multiple"
  | "not-open"
  | "already-open";

const MESSAGES: Record<WorkbenchErrorKind, (subject: string) => string> = {
  "unknown-view": (view) => `no view ${view} is contributed`,
  "no-component": (view) =>
    `the view ${view} has no component (its extension carries no reference)`,
  "no-commands": (command) => `cannot run ${command}: the workbench has no command bus`,
  "unknown-dialog": (dialog) => `no dialog ${dialog} is declared`,
  "unknown-notification": (notification) => `no notification ${notification} is declared`,
  "unknown-surface": (surface) =>
    `no surface ${surface} can be docked (no surface source holds it)`,
  "not-multiple": (view) => `the view ${view} is not multiple: it opens once, never as an instance`,
  "not-open": (view) => `the view ${view} is not open`,
  "already-open": (view) =>
    `the view ${view} is open already: close it before re-keying another tab onto it`,
};

/** The one error the workbench model throws. */
export class WorkbenchError extends Error {
  override readonly name = "WorkbenchError";
  constructor(
    readonly kind: WorkbenchErrorKind,
    /** What was asked for: a view's identity (`<fragment-id>/<view-id>`), a command's, a surface's id, ... */
    readonly view: string,
  ) {
    super(MESSAGES[kind](view));
  }
}
