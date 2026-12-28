// The application of this fragment's tests: files, with the fragment's backend registered as an
// application's host entries do, and the owner's page as far as its vault goes.

import { servePageFiles } from "@statewalker/core.host/page";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import type { VaultRequest } from "@statewalker/core.sdk";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import fragment from "../src/index.js";
import "../src/backend.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
export type Json = any;

const files = await fragmentPackage(new URL("../../system.files/", import.meta.url));

export async function runtime() {
  const app = await testApplication([l10n, workbench, files, fragment], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  // the vault, sealing by turning the text round
  const flip = (text: string) => text.split("").reverse().join("");
  servePageFiles(
    (await app.host.connect(app.runtime, "storage")) as never,
    async () => {
      throw new Error("this page keeps no storage");
    },
    {
      answer: async (r: VaultRequest) =>
        (r.op === "seal"
          ? {
              ...(r.header ? {} : { header: { test: 1 } }),
              sealed: { flipped: flip(JSON.stringify(r.value)) },
            }
          : {
              value: JSON.parse(flip((r.sealed as unknown as { flipped: string }).flipped)),
            }) as never,
    },
  );
  /** What the runtime stores of its mounts, as text. */
  const stored = async () => JSON.stringify((await app.call("describe")).mounts);
  return { run, stored };
}
