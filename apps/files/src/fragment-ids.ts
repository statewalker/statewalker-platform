// The fragments' ids before and after the rename to `org.statewalker.fragment-<name>`
// (statewalker/statewalker-root#622, #625), and the one-time migration of what the app stored under
// the old ones: profile keys and values (the kernel's records and migrations, settings, layouts with
// their view ids), the files fragment's OPFS folder, and the S3 fragment's secrets in the vault.
import type { ProfileStore, Vault } from "@statewalker/system.profile";

/** Old id → new id. */
export const RENAMED: Readonly<Record<string, string>> = Object.fromEntries(
  ["files", "text-editor", "markdown", "image-viewer", "portable-text", "s3"].map((name) => [
    `org.statewalker.${name}`,
    `org.statewalker.fragment-${name}`,
  ]),
);

/** An old id where it stands as a whole id: not followed by an id's characters. */
const OLD_ID = new RegExp(
  `(${Object.keys(RENAMED)
    .map((id) => id.replaceAll(".", "\\."))
    .join("|")})(?![\\w.-])`,
  "g",
);

/** `text` with every old id replaced by its new id (`org.statewalker.files/explorer` too). */
export function renameIds(text: string): string {
  return text.replace(OLD_ID, (id) => RENAMED[id] ?? id);
}

/** The profile key marking the profile and OPFS migrations done. */
export const PROFILE_DONE_KEY = "app/fragment-ids";
/** The profile key marking the vault migration done (it needs an unlocked vault). */
export const VAULT_DONE_KEY = "app/fragment-ids-vault";

/**
 * Every profile key naming an old id moves to the new id's key, and every value naming one is
 * rewritten. A key already present under its new name keeps its value (the old one is dropped).
 * Returns the keys moved or rewritten.
 */
export function migrateProfile(profile: ProfileStore): string[] {
  const changed: string[] = [];
  for (const key of profile.keys()) {
    if (key === PROFILE_DONE_KEY || key === VAULT_DONE_KEY) continue;
    const value = profile.get(key);
    if (value === undefined) continue;
    const text = JSON.stringify(value);
    const renamedKey = renameIds(key);
    const renamedText = renameIds(text);
    if (renamedKey === key && renamedText === text) continue;
    if (renamedKey !== key) {
      if (profile.get(renamedKey) === undefined) profile.set(renamedKey, JSON.parse(renamedText));
      profile.delete(key);
    } else {
      profile.set(key, JSON.parse(renamedText));
    }
    changed.push(key);
  }
  return changed;
}

/**
 * The files fragment's OPFS folder moves to its new name: copied entry by entry into the new
 * folder, then the old folder removed. An interrupted move is redone at the next start (the old
 * folder is still there, and the profile not marked done). Nothing happens without an old folder.
 */
export async function migrateOpfs(root: FileSystemDirectoryHandle): Promise<boolean> {
  const from = "org.statewalker.files";
  const old = await childDirectory(root, from);
  if (!old) return false;
  await copyDirectory(
    old,
    await root.getDirectoryHandle(RENAMED[from] as string, { create: true }),
  );
  await root.removeEntry(from, { recursive: true });
  return true;
}

async function childDirectory(
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<FileSystemDirectoryHandle | undefined> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return undefined;
  }
}

async function copyDirectory(
  from: FileSystemDirectoryHandle,
  to: FileSystemDirectoryHandle,
): Promise<void> {
  for await (const [name, handle] of (
    from as unknown as {
      entries(): AsyncIterable<[string, FileSystemHandle]>;
    }
  ).entries()) {
    if (handle.kind === "directory") {
      await copyDirectory(
        handle as FileSystemDirectoryHandle,
        await to.getDirectoryHandle(name, { create: true }),
      );
    } else {
      const file = await (handle as FileSystemFileHandle).getFile();
      const target = await to.getFileHandle(name, { create: true });
      const writable = await target.createWritable();
      await writable.write(await file.arrayBuffer());
      await writable.close();
    }
  }
}

/**
 * Every secret under an old id's namespace moves to the new id's. Needs an unlocked vault;
 * returns the number of secrets moved.
 */
export async function migrateVault(vault: Vault): Promise<number> {
  let moved = 0;
  for (const [from, to] of Object.entries(RENAMED)) {
    const old = vault.secrets(from);
    const renamed = vault.secrets(to);
    for (const name of await old.names()) {
      const value = await old.get(name);
      if (value !== undefined && (await renamed.get(name)) === undefined)
        await renamed.put(name, value);
      await old.delete(name);
      moved++;
    }
  }
  return moved;
}

/**
 * The boot's `migrate` step: the profile and OPFS once, the vault once it is unlocked (now, or at
 * the first unlock).
 */
export async function migrateFragmentIds(
  { profile, vault }: { readonly profile: ProfileStore; readonly vault: Vault },
  opfs: () => Promise<FileSystemDirectoryHandle | undefined> = async () =>
    navigator.storage?.getDirectory?.(),
): Promise<void> {
  if (profile.get(PROFILE_DONE_KEY) !== true) {
    migrateProfile(profile);
    // A move that fails (a full quota, a second tab removing the old folder) never stops the boot:
    // the old folder stays, and the next start tries again.
    let moved = true;
    try {
      const root = await opfs().catch(() => undefined);
      if (root) await migrateOpfs(root);
    } catch (error) {
      moved = false;
      console.error("[files] moving the files to the renamed fragment's folder:", error);
    }
    if (moved) profile.set(PROFILE_DONE_KEY, true);
  }
  if (profile.get(VAULT_DONE_KEY) === true) return;
  const run = async () => {
    await migrateVault(vault);
    profile.set(VAULT_DONE_KEY, true);
  };
  if (vault.state().status === "unlocked") return run();
  if (vault.state().status === "absent") {
    profile.set(VAULT_DONE_KEY, true);
    return;
  }
  const stop = vault.observe((state) => {
    if (state.status !== "unlocked") return;
    stop();
    run().catch((error) =>
      console.error("[files] moving the secrets to renamed fragments:", error),
    );
  });
}
