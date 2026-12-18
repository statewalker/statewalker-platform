// Whether this host runs its projects' code (statewalker/statewalker-root#859). An Astro build
// bundles the project's `astro.config.*` and runs it, its integrations' hooks and their Vite
// plugins in the realm that builds: on Node, the runtime's own process, with its files, its
// environment and its builtins; in a page, the page of the member who builds. Whoever writes a
// project's files then acts with that authority. So no project code runs unless the host's entry
// (its operator's code, never a project's) says that every writer of its projects is trusted
// with it, by calling `trustProjectCode()` once before the runtime starts. Where the host gives
// the fragment a Worker Loader, the build runs in a Worker that holds nothing but the project's
// files and needs no trust (src/isolate.ts, statewalker-platform#413).

let trusted = false;

/** This host runs its projects' Astro config and integrations with its own authority (or, with
 * `false`, no longer does). */
export function trustProjectCode(trust = true): void {
  trusted = trust;
}

/** Whether this host's entry trusted its projects' writers with its authority. */
export const projectCodeTrusted = (): boolean => trusted;
