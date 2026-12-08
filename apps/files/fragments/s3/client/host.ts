// What the host gives the S3 fragment's client half: its own secrets scope, write-only (the demo
// host's wiring, @statewalker/app-shell.browser's boot: a host gives a fragment its own scope through the
// module's `bindHost` export, as it gives the core fragments their modules). It sets and clears
// the fragment's own secrets and lists their names; it never reads a value back. The settings
// category view gets the same scope as its `secrets` prop (system.settings).

/** The vault's state as the scope tells it. */
export type VaultStatus = "absent" | "locked" | "unlocked" | "corrupt" | (string & {});

/** The fragment's own secrets: put, delete and names; never a value. */
export interface S3SecretScope {
  put(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
  /** The names set; throws while the vault is locked. */
  names(): Promise<readonly string[]>;
  state(): { readonly status: VaultStatus };
  /** Called at once, then on every change of the vault or the secrets. */
  observe(listener: () => void): () => void;
}

let bound: S3SecretScope | undefined;
const listeners = new Set<() => void>();

/** The host's binding (boot.ts calls it once the module loads). */
export function bindHost(host: { readonly secrets?: S3SecretScope }): void {
  bound = host.secrets;
  for (const listener of [...listeners]) listener();
}

/** The scope the host gave, if any. */
export function hostSecrets(): S3SecretScope | undefined {
  return bound;
}

/** Called when the host binds (tests bind their own scope). */
export function onHostBound(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
