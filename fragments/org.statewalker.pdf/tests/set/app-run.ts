// The application driven through its runtime's commands, whatever the host: for measure.ts and
// subset.ts.

import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { Search } from "@statewalker/fragment.search/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import { Read, setApp, Work } from "./app-catalog.ts";

const RT = "alice/set";
export const PROJECT = "resource://set";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;

export const addressOf = (path: string) =>
  `${PROJECT}/${path.replace(/[%#?]/g, encodeURIComponent)}`;

export function driven({ api }: Pick<HostRun, "api">) {
  const command = (c: { id: string }, args: object = {}): Promise<Json> =>
    api("runtime", RT, "run", c.id, args);
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const busy = async () =>
    (await command(ListJobs)).jobs.some((job: Json) => job.ended === undefined);
  return {
    command,
    pause,
    busy,
    create: () =>
      api("runtime", RT, "create", {
        id: RT,
        owner: "alice",
        application: setApp.id,
        mounts: ["set"],
      }),
    install: (id: string) => api("runtime", RT, "install", id),
    turn: (setting: string, on: boolean) =>
      api("runtime", RT, "setSetting", `workspace://${RT}`, setting, on),
    /** A search tells the indexes of the settings. */
    heed: () => command(Search, { query: "settings", limit: 1 }),
    /** What the chain has of each file: "read", or why it could not. */
    async states(): Promise<Map<string, string>> {
      const { files } = await command(Read, { project: PROJECT });
      return new Map(files.map((f: Json) => [f.path, f.unread ?? "read"]));
    },
    /** Until the chain and every job have nothing left; `again`: these files are read once more. */
    async settled(again?: string[]) {
      let asked = again;
      for (let quiet = 0; quiet < 2; ) {
        const { done } = await command(Work, {
          project: PROJECT,
          ...(asked ? { again: asked } : {}),
        });
        asked = undefined;
        const works = await busy();
        quiet = done && !works ? quiet + 1 : 0;
        if (done) await pause(works ? 1000 : 300);
      }
    },
  };
}
