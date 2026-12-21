// What every host must do with Valibot and `s.*` schemas (statewalker/statewalker-root#1031): a
// command's input and declared error checked by Valibot, in Valibot's words; an `s.*` input checked
// as before; stored state declared in Valibot and `s.*`, each `put` checked in the instance (on
// Cloudflare, in the fragment's own Worker), a refused one storing nothing; and the values kept
// across a sleep; a fragment all in Valibot, whose Worker carries Valibot alone.

import assert from "node:assert/strict";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import { standardSchemaApp } from "./catalog.ts";
import { Force, Load, Note, Save } from "./fragment/api.ts";
import { Add } from "./valibot-only/api.ts";

const RT = "alice/standard-schema";

export async function standardSchemaScenario(
  { api, restart }: Pick<HostRun, "api" | "restart">,
  log: (line: string) => void = console.log,
) {
  const run = (command: { id: string }, args: object = {}) =>
    api("runtime", RT, "run", command.id, args);

  log("\n1. A Valibot command: its input and its declared error checked by Valibot");
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: standardSchemaApp.id });
  assert.deepEqual(await run(Save, { name: "Ada", count: 2 }), { saved: 2 });
  await assert.rejects(run(Save, { name: "Ada Lovelace", count: 2 }), /Ten characters at most/);
  await assert.rejects(run(Save, { name: "Ada", count: 2, more: 1 }), /Invalid arguments/);
  await assert.rejects(run(Save, { name: "Ada", count: 101 }), /At most 100/);
  log("   saved Ada; a long name refused in Valibot's words; the ceiling a declared error");

  log("\n2. An s.* command, checked as before");
  assert.equal(await run(Note, { text: "hi" }), "hi");
  await assert.rejects(run(Note, { text: "too long" }), /5 characters at most/);
  log("   a note kept; a long one refused");

  log("\n3. Stored state in Valibot: a put its schema refuses stores nothing");
  assert.equal(await run(Force, { count: -1 }), "refused");
  assert.equal(await run(Force, { count: 1.5 }), "refused");
  assert.equal(await run(Force, { count: 7 }), "stored");
  log("   -1 and 1.5 refused in the instance, 7 stored");

  log("\n4. A fragment all in Valibot (its Worker carries no @cfworker/json-schema)");
  assert.deepEqual(await run(Add, { by: 2 }), { total: 2 });
  await assert.rejects(run(Add, { by: 11 }), /Ten at most/);
  log("   added 2; 11 refused in Valibot's words");

  log("\n5. Sleep: what was stored is kept");
  await restart();
  assert.deepEqual(await run(Load), { name: "Ada", count: 7, note: "hi" });
  assert.deepEqual(await run(Add, { by: 1 }), { total: 3 });
  log("   Ada, 7, hi; the total 3");
}
