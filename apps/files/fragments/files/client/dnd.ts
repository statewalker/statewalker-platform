// The files' drag payload, shared by the Explorer, the file panels and the editor area: the
// dragged URIs, one per line, under a type of our own (so only file drags are taken), plus a
// `text/uri-list` and a `text/plain` copy for other targets. A browser empties a DataTransfer
// once the drop's synchronous phase ends: read it before the first `await`.

export const DRAG_TYPE = "application/x-statewalker-files";

export function setDragData(dataTransfer: DataTransfer, uris: readonly string[]): void {
  const list = uris.join("\n");
  dataTransfer.setData(DRAG_TYPE, list);
  dataTransfer.setData("text/uri-list", list);
  dataTransfer.setData("text/plain", list);
  dataTransfer.effectAllowed = "copyMove";
}

/** Whether a drag carries files of ours (readable during dragover: types only). */
export function isFilesDrag(dataTransfer: DataTransfer | null): boolean {
  return dataTransfer?.types.includes(DRAG_TYPE) ?? false;
}

/** The dragged URIs (at drop time). */
export function dragUris(dataTransfer: DataTransfer | null): string[] {
  return (dataTransfer?.getData(DRAG_TYPE) ?? "")
    .split("\n")
    .filter((u) => u.startsWith("file:///"));
}

/**
 * The operation the keys held at the drop preselect: Ctrl, Alt or Cmd copy, Shift moves;
 * nothing held, nothing preselected.
 */
export function modifierOp(event: {
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): "copy" | "move" | undefined {
  if (event.ctrlKey || event.altKey || event.metaKey) return "copy";
  if (event.shiftKey) return "move";
  return undefined;
}
