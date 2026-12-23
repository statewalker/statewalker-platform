// What this browser keeps for the page's address, and what losing it costs. Every application
// opened from one address shares that space, so the measure covers them all:
//
//   files         the storages mounted "in this browser" (OPFS `pm-page-<root>`, and `pm-<root>`
//                 for a runtime in the tab)
//   applications  the rest of OPFS: the databases and files of runtimes that run in the tab
//   settings      the page's localStorage: layouts and what fragments remember
//   passkeys      the passkeys that open the vault here
//   folders       access to the folders the person picked (the files stay on their disk)
//   other         what the browser counts and the page cannot name: IndexedDB, caches
//
// The files are the only part a person can copy: they go into a folder they pick.

import { folderHandles } from "@statewalker/core.host.browser";

export type PartKind = "files" | "applications" | "settings" | "passkeys" | "folders" | "other";

/** What happens once the browser clears a part: gone, or back once the person gives it again. */
export type Recovery = "lost" | "again";

export interface DataPart {
  kind: PartKind;
  recovery: Recovery;
  bytes: number;
  /** How many of them, where the count says more than the size (folders, passkeys). */
  count?: number;
}

export interface BrowserData {
  parts: DataPart[];
  used: number;
  /** What the browser allows this address; undefined when it does not say. */
  quota?: number;
  /** Whether the browser promised not to clear it on its own; undefined when it cannot. */
  persisted?: boolean;
}

/** What the measure reads, so that a test gives its own. */
export interface BrowserStores {
  storage?: Pick<StorageManager, "estimate" | "getDirectory" | "persist" | "persisted">;
  local?: Pick<Storage, "key" | "getItem" | "length">;
  folders(): Promise<string[]>;
}

const attempt = <T>(read: () => T): T | undefined => {
  try {
    return read();
  } catch {
    return undefined; // storage refused (a private window)
  }
};

export const thisBrowser = (): BrowserStores => ({
  storage: globalThis.navigator?.storage,
  local: attempt(() => localStorage),
  folders: () => folderHandles.keys(),
});

const PASSKEY = "statewalker.vault-passkey:";
const isFiles = (name: string) => name.startsWith("pm-");

type Dir = FileSystemDirectoryHandle & {
  entries(): AsyncIterable<[string, FileSystemHandle]>;
};

async function sizeOf(handle: FileSystemHandle): Promise<number> {
  if (handle.kind === "file") {
    // a file removed since it was listed counts for nothing
    const file = await (handle as FileSystemFileHandle).getFile().catch(() => undefined);
    return file?.size ?? 0;
  }
  let bytes = 0;
  for await (const [, child] of (handle as Dir).entries()) bytes += await sizeOf(child);
  return bytes;
}

/** Measures what this browser keeps for the page's address. A store it cannot read counts as
 * empty, so the others are still shown. */
export async function measureBrowserData(stores = thisBrowser()): Promise<BrowserData> {
  const { storage, local } = stores;
  const bytes: Record<PartKind, number> = {
    files: 0,
    applications: 0,
    settings: 0,
    passkeys: 0,
    folders: 0,
    other: 0,
  };
  let passkeys = 0;
  for (let i = 0; i < (local?.length ?? 0); i++) {
    const key = local?.key(i) ?? "";
    const size = 2 * (key.length + (local?.getItem(key)?.length ?? 0)); // UTF-16
    if (key.startsWith(PASSKEY)) passkeys++;
    bytes[key.startsWith(PASSKEY) ? "passkeys" : "settings"] += size;
  }
  try {
    const root = (await storage?.getDirectory?.()) as Dir | undefined;
    if (root)
      for await (const [name, handle] of root.entries())
        bytes[isFiles(name) ? "files" : "applications"] += await sizeOf(handle);
  } catch {
    // no OPFS here
  }
  const folders = (await stores.folders().catch(() => [])).length;
  const estimate = await storage?.estimate?.().catch(() => undefined);
  const known = bytes.files + bytes.applications;
  bytes.other = Math.max(0, (estimate?.usage ?? 0) - known);

  const parts: DataPart[] = [
    { kind: "files", recovery: "lost", bytes: bytes.files },
    { kind: "applications", recovery: "lost", bytes: bytes.applications },
    { kind: "settings", recovery: "lost", bytes: bytes.settings },
    { kind: "other", recovery: "lost", bytes: bytes.other },
    { kind: "folders", recovery: "again", bytes: 0, count: folders },
    { kind: "passkeys", recovery: "again", bytes: bytes.passkeys, count: passkeys },
  ];
  const persisted = await storage?.persisted?.().catch(() => undefined);
  return {
    parts: parts.filter((p) => p.bytes > 0 || p.count),
    used: parts.reduce((sum, p) => sum + p.bytes, 0),
    ...(estimate?.quota ? { quota: estimate.quota } : {}),
    ...(persisted === undefined || !storage?.persist ? {} : { persisted }),
  };
}

/** Asks the browser not to clear this address's data on its own; false when it says no. */
export const protectBrowserData = async (stores = thisBrowser()): Promise<boolean> =>
  (await stores.storage?.persist?.().catch(() => false)) ?? false;

/** `name` as any disk takes it, and unlike those `taken` there: a browser's private storage keeps
 * names that a disk refuses, and tells apart those that differ by case alone. */
function nameOn(taken: Set<string>, name: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: disks refuse them
  const clean = name.replace(/[\u0000-\u001f:?*"<>|\\]/g, "_").replace(/[. ]+$/, "_");
  const dot = clean.lastIndexOf(".");
  const [stem, ending] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
  const same = (n: string) => n.normalize("NFC").toLowerCase();
  let free = clean;
  for (let n = 2; taken.has(same(free)); n++) free = `${stem} (${n})${ending}`;
  taken.add(same(free));
  return free;
}

/** What a copy did: how many files it wrote, and those it could not. */
interface Copied {
  files: number;
  skipped: string[];
}

/** Copies a folder's entries; one that fails is skipped, and the others still copied. */
async function copyInto(from: Dir, to: FileSystemDirectoryHandle, path: string, did: Copied) {
  const taken = new Set<string>();
  for await (const [name, handle] of from.entries()) {
    const at = `${path}/${name}`;
    try {
      const as = nameOn(taken, name);
      if (handle.kind === "directory") {
        await copyInto(handle as Dir, await to.getDirectoryHandle(as, { create: true }), at, did);
        continue;
      }
      const file = await (handle as FileSystemFileHandle).getFile();
      const out = await (await to.getFileHandle(as, { create: true })).createWritable();
      await file.stream().pipeTo(out);
      did.files++;
    } catch {
      did.skipped.push(at);
    }
  }
}

/** Copies the files kept in this browser into a new folder of `target`, named after the day:
 * nothing already there is replaced. `skipped` names the files and folders it could not copy. */
export async function copyBrowserFiles(
  target: FileSystemDirectoryHandle,
  day = new Date(),
  stores = thisBrowser(),
): Promise<{ folder: string } & Copied> {
  const taken = new Set<string>();
  for await (const [name] of (target as Dir).entries()) taken.add(name);
  const two = (n: number) => String(n).padStart(2, "0");
  const base = `browser-files-${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  let folder = base;
  for (let n = 2; taken.has(folder); n++) folder = `${base}-${n}`;
  const root = (await stores.storage?.getDirectory()) as Dir | undefined;
  const into = await target.getDirectoryHandle(folder, { create: true });
  const did: Copied = { files: 0, skipped: [] };
  if (root)
    for await (const [name, handle] of root.entries())
      if (handle.kind === "directory" && isFiles(name)) {
        // the storage's own name, without the page's prefix
        const own = name.replace(/^pm-(page-)?/, "");
        const as = name.startsWith("pm-page-") ? own : `${own}-in-tab`;
        await copyInto(handle as Dir, await into.getDirectoryHandle(as, { create: true }), as, did);
      }
  return { folder, ...did };
}
