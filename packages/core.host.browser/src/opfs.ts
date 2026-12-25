// The origin's private file system, for the application's Worker. CellB gives a Worker's code
// workerd's `navigator`, which has no `storage`: the browser host, whose `navigator` is the
// browser's, leaves the way to it on the realm both run in.

const ROOT = Symbol.for("@statewalker/core.host.browser/opfs-root");
type Realm = { [ROOT]?: () => Promise<FileSystemDirectoryHandle> };

/** Called by the browser host before the application's Worker runs. */
export function shareOpfs(): void {
  (globalThis as Realm)[ROOT] = () => navigator.storage.getDirectory();
}

/** The root of the origin's private file system, in the Worker's code or outside it. */
export function opfsRoot(): Promise<FileSystemDirectoryHandle> {
  return (globalThis as Realm)[ROOT]?.() ?? navigator.storage.getDirectory();
}
