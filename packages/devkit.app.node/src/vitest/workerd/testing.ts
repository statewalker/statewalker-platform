// `@statewalker/core.host.node/testing` for tests that run inside workerd (index.ts aliases it).

import { ARCHIVED } from "virtual:statewalker/archive";
import {
  type TestApplicationOptions,
  testApplicationOn,
  type UpgradeOptions,
  upgradeKeepsOn,
} from "@statewalker/core.host/testing";
import { type AnyFragment, withServer } from "@statewalker/core.sdk";
import { localHost } from "./host.js";

export type { TestApplicationOptions, UpgradeOptions } from "@statewalker/core.host/testing";

/** What the tests run on: the fragment under test from its sources, or from its built archive. */
export const testHost = (ARCHIVED ? "archive" : "workerd") as "node" | "workerd" | "archive";

type Entry = string | { source?: string; import?: string; default?: string };

/** A fragment package's halves, paired by its entries, as on Node: there is no file system here,
 * so its `package.json` is imported, which Vite answers. */
export async function fragmentPackage(dir: URL): Promise<AnyFragment> {
  const load = async (file: string) =>
    (await import(/* @vite-ignore */ new URL(file, dir).href)) as Record<string, unknown>;
  const pkg = (await load("package.json")).default as {
    version?: string;
    exports?: Record<string, Entry>;
  };
  const half = async (name: string) => {
    const entry = pkg.exports?.[name];
    const file =
      typeof entry === "string" ? entry : (entry?.source ?? entry?.import ?? entry?.default);
    return file ? await load(file) : undefined;
  };
  const runtime = (await half("."))?.default as AnyFragment | undefined;
  if (!runtime) throw new Error(`fragmentPackage: ${dir.href} has no default export at "."`);
  const server = (await half("./server"))?.server as AnyFragment["server"];
  return withServer(runtime, server, { version: pkg.version });
}

/** An app runtime of a minimal application of `fragments`, on the Worker inside workerd. */
export const testApplication = (
  fragments: AnyFragment[],
  options: TestApplicationOptions = {},
): ReturnType<typeof testApplicationOn<ReturnType<typeof localHost>>> =>
  testApplicationOn(localHost, fragments, options);

/** The upgrade test (core.host's test-upgrade.ts), over the same Durable Objects. In the `archive`
 * project, the server part is upgraded from one archive to another, in its facet. */
export const upgradeKeeps = (fragments: AnyFragment[], options: UpgradeOptions): Promise<void> =>
  upgradeKeepsOn(localHost, crypto.randomUUID(), fragments, options);
