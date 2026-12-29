// Files of the computer dropped on the page. A view that takes them (`useDrop`'s `onFiles`) reads
// them here, folders with everything in them; anywhere else the page refuses them: the browser
// would open the file in the page's place.

export interface Dropped {
  /** Each file with its path in what was dropped ("a.txt", "photos/2026/b.jpg"). */
  files: { path: string; file: File }[];
  /** The folders, those with nothing in them too. */
  folders: string[];
}

const entriesOf = (folder: FileSystemDirectoryEntry) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => {
    const reader = folder.createReader();
    const all: FileSystemEntry[] = [];
    // a browser gives a folder's entries some at a time
    const next = () =>
      reader.readEntries((some) => {
        if (!some.length) return resolve(all);
        all.push(...some);
        next();
      }, reject);
    next();
  });

/** What was dropped. To call in the drop itself: the browser empties it once its handlers end. */
export function droppedFiles(dropped: DataTransfer): Promise<Dropped> {
  const out: Dropped = { files: [], folders: [] };
  const items = [...dropped.items].filter((item) => item.kind === "file");
  const roots = items.map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
  const read = async (entry: FileSystemEntry, at: string): Promise<void> => {
    const path = `${at}${entry.name}`;
    if (entry.isDirectory) {
      out.folders.push(path);
      for (const e of await entriesOf(entry as FileSystemDirectoryEntry)) await read(e, `${path}/`);
    } else {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      out.files.push({ path, file });
    }
  };
  return (async () => {
    for (const root of roots) {
      if (root instanceof File) out.files.push({ path: root.name, file: root });
      else if (root) await read(root, "");
    }
    return out;
  })();
}

/** Files dropped where no view takes them do nothing. A field and an editor keep their own way. */
export function refuseStrayFiles(): void {
  const refuse = (e: DragEvent) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
    const at = e.target instanceof Element ? e.target : undefined;
    if (at?.closest("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  };
  addEventListener("dragover", refuse);
  addEventListener("drop", refuse);
}
