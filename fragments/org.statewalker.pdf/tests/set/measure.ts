import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setApp, Work, Read } from "./app-catalog.ts";
import { WriteFile } from "@statewalker/system.files/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import { usage, allTables } from "./meter.ts";
import type { SetFile } from "./prepare.ts";
export async function measure(run: HostRun, o: { host: string; set: string; small: boolean; mark: string; data: string }) {
  const RT = "alice/set"; const api = run.api;
  const cmd = (c: { id: string }, a: object = {}) => api("runtime", RT, "run", c.id, a);
  const set = JSON.parse(readFileSync(join(o.set, "set.json"), "utf8")) as SetFile[];
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: setApp.id, mounts: ["set"] });
  const t = Date.now();
  for (const f of set) await cmd(WriteFile, { uri: `resource://set/${f.path.replace(/[%#?]/g, encodeURIComponent)}`, base64: readFileSync(join(o.set, f.path)).toString("base64") });
  console.log("written", Date.now() - t, usage(o.mark));
  await run.restart();
  await cmd(ListJobs); console.log("woken", usage(o.mark));
  const t1 = Date.now();
  while (!(await cmd(Work, { project: "resource://set" })).done);
  console.log("read", Date.now() - t1, usage(o.mark));
  const { files } = await cmd(Read, { project: "resource://set" });
  const c: Record<string, number> = {}; for (const f of files) c[f.unread ?? "read"] = (c[f.unread ?? "read"] ?? 0) + 1; console.log(c);
  for (const d of allTables(o.data)) console.log(d.path.slice(-90), d.size, d.tables);
}
