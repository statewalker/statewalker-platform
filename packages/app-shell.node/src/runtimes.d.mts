import type { Runtime } from "./launch.mjs";

export type { Runtime };

/** Every launch configuration. */
export const ALL_RUNTIMES: readonly Runtime[];

/** Where the `celld` configuration finds celld: CELLD_BIN, else ~/.cache/celld/celld. */
export function celldBin(): string;

/** Why a runtime cannot start here, or `undefined` when it can. */
export function missing(runtime: Runtime): string | undefined;

/** The runtimes this run tests, as `NOTES_RUNTIMES` names them, else every one that can start. */
export function selectedRuntimes(env?: string): Runtime[];

/** Of the runtimes a test file covers, those this run tests. */
export function runtimes<T extends Runtime>(covered: readonly T[]): T[];
