// A fragment's test application (statewalker-platform#338): a minimal application of the given
// fragments only (the fragment under test and those it requires), in an app runtime of the
// in-process host, driven through the runtime's command API as every caller drives it: through
// the edge, signed in as the runtime's owner (or another user it is shared with). A
// fragment's own tests use it to test it through its commands, red/green, without any
// application of apps/.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type TestApplicationOptions,
  testApplicationOn,
  type UpgradeOptions,
  upgradeKeepsOn,
} from "@statewalker/core.host/testing";
import { type AnyFragment, withServer } from "@statewalker/core.sdk";
import { localHost } from "./local-host.js";

export type { TestApplicationOptions, UpgradeOptions } from "@statewalker/core.host/testing";

/** What the tests run on: `node`, the in-process host; in the devkit's Vitest preset also `workerd`,
 * and `archive`, where the fragment under test is its built archive, installed from the host's
 * store. For a test of what one of them does not do. */
export const testHost = "node" as "node" | "workerd" | "archive";

type Entry = string | { source?: string; import?: string; default?: string };

/**
 * A fragment package's halves, paired by its entries (prototype P1, H5 and H8): its runtime half
 * (`.`, the default export) and its server part (`./server`, the export `server`), each a module
 * of its own, and its version from its `package.json`. `dir`: the package's folder (a `file:`
 * URL, `new URL("..", import.meta.url)` from its tests). The sources are imported (`source`
 * condition) when the package declares them, as its tests run them; else the built files.
 */
export async function fragmentPackage(dir: URL): Promise<AnyFragment> {
  const pkg = JSON.parse(readFileSync(new URL("package.json", dir), "utf8")) as {
    version?: string;
    exports?: Record<string, Entry>;
  };
  const fileOf = (entry: Entry | undefined) =>
    typeof entry === "string" ? entry : (entry?.source ?? entry?.import ?? entry?.default);
  const load = async (name: string) => {
    const file = fileOf(pkg.exports?.[name]);
    return file ? ((await import(new URL(file, dir).href)) as Record<string, unknown>) : undefined;
  };
  const runtime = (await load("."))?.default as AnyFragment | undefined;
  if (!runtime) throw new Error(`fragmentPackage: ${dir.href} has no default export at "."`);
  const server = (await load("./server"))?.server as AnyFragment["server"];
  return withServer(runtime, server, { version: pkg.version });
}

/** An app runtime of a minimal application of `fragments` on the in-process host (core.host's
 * test-application.ts). */
export const testApplication = (fragments: AnyFragment[], options: TestApplicationOptions = {}) =>
  testApplicationOn(localHost, fragments, options);

/** Upgrades an application of `fragments` over its data, and throws unless what `write` wrote is
 * still read by `read`, and shown by the open `view` (core.host's test-upgrade.ts). */
export async function upgradeKeeps(
  fragments: AnyFragment[],
  options: UpgradeOptions,
): Promise<void> {
  const data = mkdtempSync(join(tmpdir(), "statewalker-upgrade-"));
  try {
    await upgradeKeepsOn(localHost, data, fragments, options);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
}
