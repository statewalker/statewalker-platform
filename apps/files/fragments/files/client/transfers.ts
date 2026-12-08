// Copies and moves of several entries into a folder (the `copy-to` and `move-to` commands, and
// drag and drop): names that clash are replaced, kept both (free names) or skipped, as the user
// says in a dialog; a drop asks first whether to copy or to move. File panels: `new-panel` and
// `open-panel` open the `panel` view as a new instance (beside a panel already open), and a drop
// of files onto the editor area opens them.
import { dialogs } from "@statewalker/client.core";
import {
  basenameOf,
  type ClashPolicy,
  clashesOf,
  dropOptions,
  filesError,
  invalidDrop,
  parentOf,
  planTransfer,
  type TransferOp,
  type TransferSource,
  toUri,
} from "@statewalker/files.core";
import { dragUris, isFilesDrag } from "@statewalker/files.view.react";
import {
  choicesFor,
  closeViewsWithin,
  dialog,
  folderFor,
  moveTo,
  openCommand,
  openedViews,
  openView,
  PANEL_VIEW,
  report,
} from "./commands.js";
import { changed, copyEntry, namesIn, removeEntry, roots, stat, statOrFail } from "./files.js";
import { quote, t, tp } from "./i18n.js";
import { requestSelect } from "./selection.js";

const CLASH_ACTIONS: readonly string[] = ["replace", "keep-both", "skip"];

/** A folder's name as dialogs say it: a mount's title, else its name. */
async function folderName(uri: string): Promise<string> {
  return (await stat(uri))?.name || basenameOf(uri) || uri;
}

async function sourcesOf(from: readonly string[]): Promise<TransferSource[]> {
  const entries = await Promise.all(from.map((uri) => statOrFail(toUri(uri))));
  return entries.map((e) => ({ uri: e.uri, kind: e.kind }));
}

async function targetFolder(to: string): Promise<string> {
  const entry = await statOrFail(toUri(to));
  if (entry.kind !== "directory")
    throw filesError("not-a-folder-name", { name: entry.name }, "{name} is not a folder.");
  return entry.uri;
}

const insideItself = (source: TransferSource) =>
  filesError(
    "inside-itself",
    { name: basenameOf(source.uri) },
    "Cannot put “{name}” inside itself.",
  );

/**
 * Copy or move `from` into the folder `to`. Names the folder holds already are replaced, kept
 * both or skipped by `clash`, asked in a dialog when not given (Cancel does nothing). Steps that
 * fail do not stop the others; one notification lists them.
 */
export async function transfer(
  op: TransferOp,
  from: readonly string[],
  to: string,
  clash?: ClashPolicy,
): Promise<{ uris: string[]; skipped: string[]; cancelled?: boolean }> {
  const target = await targetFolder(to);
  const sources = await sourcesOf(from);
  const invalid = invalidDrop(sources, target);
  if (invalid) throw insideItself(invalid);
  const existing = await namesIn(target);
  let policy = clash;
  const clashing = clashesOf(sources, target, existing);
  if (clashing.length > 0 && policy === undefined) {
    const answer = await dialogs.show(dialog("clash"), {
      folder: await folderName(target),
      names: clashing.map((n) => quote(n)),
      count: clashing.length,
    });
    if (!answer.action || !CLASH_ACTIONS.includes(answer.action))
      return { uris: [], skipped: [], cancelled: true };
    policy = answer.action as ClashPolicy;
  }
  const plan = planTransfer({ sources, target, existing, op, clash: policy ?? "keep-both" });
  const written: string[] = [];
  const failures: string[] = [];
  for (const step of plan.steps) {
    try {
      if (step.replace) {
        if (!(await closeViewsWithin(step.to)))
          throw filesError(
            "unsaved-open",
            { name: basenameOf(step.to) },
            "“{name}” is still open with unsaved changes.",
          );
        await removeEntry(step.to);
      }
      if (step.op === "move") await moveTo(step.from, step.to);
      else await copyEntry(step.from, step.to);
      written.push(step.to);
    } catch (error) {
      failures.push(`${basenameOf(step.from)}: ${error instanceof Error ? error.message : error}`);
    }
  }
  changed(target, ...plan.steps.map((s) => parentOf(s.from)));
  requestSelect(...written);
  if (failures.length > 0) {
    const total = plan.steps.length;
    report(
      tp(
        "transfer.failed",
        total,
        { one: "{failed} of {count} item failed", other: "{failed} of {count} items failed" },
        { failed: failures.length },
      ),
      failures.join("\n"),
    );
  }
  return { uris: written, skipped: plan.skipped };
}

/** `copy-to`: copy entries into a folder. */
export async function copyToCommand(input: { from: string[]; to: string; clash?: ClashPolicy }) {
  return transfer("copy", input.from, input.to, input.clash);
}

/** `move-to`: move entries into a folder, their open editors following. */
export async function moveToCommand(input: { from: string[]; to: string; clash?: ClashPolicy }) {
  return transfer("move", input.from, input.to, input.clash);
}

/** The operation picked last in this session: offered first by the next drop. */
let lastOp: TransferOp | undefined;

/**
 * A drop of `from` onto the folder `to`: refused into itself; otherwise the user picks Copy or
 * Move (the one `preset` names first, else the last one picked), then `transfer`.
 */
export async function dropEntries(
  from: readonly string[],
  to: string,
  preset?: TransferOp,
): Promise<void> {
  try {
    const target = await targetFolder(to);
    const sources = await sourcesOf(from);
    const invalid = invalidDrop(sources, target);
    if (invalid) throw insideItself(invalid);
    const ops = dropOptions(sources, target);
    const first = preset ?? lastOp ?? "copy";
    const ordered = ops.includes(first) ? [first, ...ops.filter((o) => o !== first)] : ops;
    const what =
      sources.length === 1
        ? quote(basenameOf(sources[0]?.uri ?? ""))
        : tp("items", sources.length, { one: "{count} item", other: "{count} items" });
    const folder = await folderName(target);
    const answer = await dialogs.show(dialog("drop"), {
      what,
      folder,
      choices: ordered.map((op) => ({
        id: op,
        label: op === "copy" ? t("drop.copy", {}, "Copy") : t("drop.move", {}, "Move"),
        description:
          op === "copy"
            ? t("drop.copy-description", { what, folder }, "Copy {what} to “{folder}”")
            : t("drop.move-description", { what, folder }, "Move {what} to “{folder}”"),
      })),
    });
    if (answer.action !== "ok" || (answer.value !== "copy" && answer.value !== "move")) return;
    lastOp = answer.value;
    await transfer(answer.value, from, target);
  } catch (error) {
    report(t("failed.drop", {}, "Could not drop"), error);
  }
}

// --- File panels -------------------------------------------------------------------------------

let panels = 0;

/** Open a new file panel on `folder`: beside the panels open already, else in the centre. */
export async function openPanel(folder: string): Promise<string> {
  const entry = await statOrFail(toUri(folder));
  if (entry.kind !== "directory")
    throw filesError("not-a-folder-name", { name: entry.name }, "{name} is not a folder.");
  const open = (await openedViews()).some((v) => v.view === PANEL_VIEW);
  panels++;
  const instance = `panel-${Date.now().toString(36)}-${panels}`;
  return openView({
    view: PANEL_VIEW,
    instance,
    input: { uri: entry.uri },
    title: entry.name || entry.uri,
    ...(open ? { side: true } : {}),
  });
}

/** `new-panel`: a file panel on `uri`, else on the first mount. */
export async function newPanelCommand(input: { uri?: string } = {}) {
  const folder = input.uri ?? (await roots())[0];
  if (!folder) throw filesError("no-mount-to-show", {}, "There is no mount to show.");
  return { id: await openPanel(folder) };
}

/** `open-panel`: a file panel on the folder given or selected (a file's folder). */
export async function openPanelCommand(input: { uri?: string } = {}) {
  return { id: await openPanel(await folderFor(input.uri)) };
}

/** Open what was dropped on the editor area: files in their editors, folders in file panels. */
async function openDropped(uris: readonly string[]): Promise<void> {
  for (const uri of uris) {
    try {
      const entry = await statOrFail(uri);
      if (entry.kind === "directory") await openPanel(entry.uri);
      else if (choicesFor(entry).length > 0) await openCommand({ uri: entry.uri });
    } catch (error) {
      report(t("failed.open-dropped", {}, "Could not open"), error);
    }
  }
}

/** Elements that take file drops themselves (the Explorer's tree, the panels). */
export const OWN_DROP_ZONE = "[data-files-drop]";

let editorDrops = false;

/**
 * Files dragged from the Explorer or a panel and dropped on a view of the dock that does not take
 * them itself (an editor) open there: listened for on the window, in the capture phase, so the
 * dock's own drop handling never sees them.
 */
export function installEditorAreaDrops(): void {
  if (editorDrops || typeof window === "undefined") return;
  editorDrops = true;
  const onArea = (event: DragEvent) => {
    const element = event.target instanceof Element ? event.target : undefined;
    return (
      isFilesDrag(event.dataTransfer) &&
      element !== undefined &&
      element.closest(OWN_DROP_ZONE) === null &&
      element.closest(".dv-content-container, .dv-void-container") !== null
    );
  };
  window.addEventListener(
    "dragover",
    (event) => {
      if (!onArea(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    },
    true,
  );
  window.addEventListener(
    "drop",
    (event) => {
      if (!onArea(event)) return;
      event.preventDefault();
      event.stopPropagation();
      void openDropped(dragUris(event.dataTransfer));
    },
    true,
  );
}
