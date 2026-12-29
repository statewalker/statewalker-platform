// The upgrade test of a fragment (statewalker/statewalker-root#1103), whatever host runs it: its
// version before is installed, used and shown in a view; the version after takes its place over the
// same storage; what the first wrote must still be read, and the open view must show it. Bound to a
// host as test-application.ts is.

import type { AnyFragment } from "@statewalker/core.sdk";
import { Subscriber } from "./subscriber.js";
import {
  type TestApplicationOptions,
  type TestHost,
  type TestHostOptions,
  testApplicationOn,
} from "./test-application.js";

type Command = { id: string };
/** The part of a test application the test's functions use. */
export interface UpgradedApplication {
  run(command: Command | string, args?: object): Promise<unknown>;
  runAs(user: string, command: Command | string, args?: object): Promise<unknown>;
}

export interface UpgradeOptions extends Pick<TestApplicationOptions, "owner" | "settings"> {
  /** The fragments before the upgrade; the same ones by default: what is tested then is that no
   * data is only in the memory of the instance that is replaced. Data in a variable of a module is
   * found only where the version after is loaded anew, in the preset's `archive` project: on Node
   * and in `workerd` both versions are one imported module. */
  from?: AnyFragment[];
  /** Writes data, with the version before. */
  write(app: UpgradedApplication): Promise<unknown>;
  /** Reads it: the same value is expected from the version after. */
  read(app: UpgradedApplication): Promise<unknown>;
  /** A view kept open across the upgrade: the command that opens it, and whether its model shows
   * what was written. */
  view?: {
    open: Command;
    // biome-ignore lint/suspicious/noExplicitAny: a view's model is JSON
    shows(model: any): boolean;
  };
}

/**
 * Upgrades an application of `fragments` over its data and throws, saying what is missing, unless
 * the data written before is read after and the open view still shows it. `data`: a place of its own
 * for the host to keep its objects in.
 */
export async function upgradeKeepsOn<H extends TestHost>(
  start: (
    catalog: Parameters<Parameters<typeof testApplicationOn>[0]>[0],
    options: TestHostOptions,
  ) => H,
  data: string,
  fragments: AnyFragment[],
  { from, write, read, view, ...options }: UpgradeOptions,
): Promise<void> {
  const compiled = from !== undefined;
  const before = await testApplicationOn(start, from ?? fragments, { ...options, data, compiled });
  let surface: string | undefined;
  const shown = async (app: typeof before, when: string) => {
    if (!view) return;
    const tab = new Subscriber("tab", await app.connect());
    surface ??= ((await app.run(view.open)) as { surfaceId: string }).surfaceId;
    const id = surface;
    await tab
      .until(() => tab.model(id) !== undefined && view.shows(tab.model(id)))
      .catch(() => {
        const model = tab.model(id);
        throw new Error(
          model
            ? `${when} the upgrade, the view ${id} does not show the data: ${JSON.stringify(model)}`
            : `${when} the upgrade, the view ${id} is not open`,
        );
      });
  };
  let kept: string;
  try {
    const empty = JSON.stringify(await read(before));
    await write(before);
    kept = JSON.stringify(await read(before));
    if (kept === empty)
      throw new Error(`The upgrade test writes nothing that it reads: ${kept} before and after`);
    await shown(before, "Before");
  } finally {
    await before.host.close();
  }

  const after = await testApplicationOn(start, fragments, {
    ...options,
    data,
    compiled,
    again: true,
  });
  try {
    const found = await read(after).then(JSON.stringify, (e: Error) => `an error, ${e.message}`);
    if (found !== kept)
      throw new Error(`The upgrade lost data: it was ${kept}, and is now ${found}`);
    // the page connects again, and the view it had open is there without opening it
    await shown(after, "After");
  } finally {
    await after.host.close();
  }
}
