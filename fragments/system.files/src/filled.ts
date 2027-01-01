// A mount's storage spec with its secrets, which the vault of the mount's owner keeps. A locked
// vault asks for its password on the owner's page, which may take them minutes: whatever reads the
// storage meanwhile (the repositories, the searches, a view that opens) is refused soon instead of
// waiting too, and reads it again once the vault is open.

import { type FilesSpec, type Mount, Vault } from "@statewalker/core.sdk";

/** How long a call waits for the vault (ms): an open one answers well within it. */
const PATIENCE = 1500;

interface Asked {
  /** What was asked for: a mount may be configured anew meanwhile. */
  of: string;
  spec: Promise<FilesSpec>;
  /** Somebody was refused meanwhile. */
  refused: boolean;
}
const asked = new WeakMap<Mount, Asked>();

/** `spec` of `mount` with its secrets, or a failure while the vault is asked for its
 * password. */
export async function filledSpec(mount: Mount, spec: FilesSpec): Promise<FilesSpec> {
  const of = JSON.stringify(spec);
  const known = asked.get(mount);
  const before = known?.of === of ? known : undefined;
  const asking: Asked = before ?? {
    of,
    spec: mount.workspace.require(Vault).fill(spec),
    refused: false,
  };
  if (!before) {
    asked.set(mount, asking);
    const done = () => asked.get(mount) === asking && asked.delete(mount);
    asking.spec.then(() => {
      done();
      // whoever was refused reads it again
      if (asking.refused) mount.workspace.changed(mount.root);
    }, done);
  }
  if (!asking.refused) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((done) => {
      timer = setTimeout(() => done(undefined), PATIENCE);
    });
    const filled = await Promise.race([asking.spec, late]).finally(() => clearTimeout(timer));
    if (filled) return filled;
    asking.refused = true;
  }
  throw new Error("The vault that keeps the key of this storage is locked: unlock it");
}
