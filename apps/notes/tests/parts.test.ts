// What the notes application is made of (statewalker/statewalker-root#1221): `parts` names every
// object on the host's disk that is alice's, and none of bob's beside them. The first trial of a
// move (statewalker-root's research moving-running-applications) picked them by the catalog's
// names, and took every Workflow instance there was.

import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename } from "node:path";
import type { RuntimeParts } from "@statewalker/core.host";
import { localHost } from "@statewalker/core.host.node";
import { AddNote } from "@statewalker/fragment.notes/api";
import { ID as EXPORT, ExportSlowly, ListExports } from "@statewalker/fragment.notes-export/api";
import { WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

interface Namespace {
  idFromName(name: string): { toString(): string };
}

test("parts names every object of the application on the disk, and no one else's", async () => {
  const data = mkdtempSync(`${tmpdir()}/notes-parts-`);
  const h = localHost(catalog, { data });
  try {
    const jobs: Record<string, string> = {};
    for (const user of ["alice", "bob"]) {
      const id = `${user}/notes`;
      const run = (c: { id: string }, args: object = {}) => h.api("runtime", id, "run", c.id, args);
      await h.api("runtime", id, "create", {
        id,
        owner: user,
        application: "org.statewalker.app.notes",
      });
      await h.api("runtime", id, "install", EXPORT);
      await run(AddNote, { text: `${user}'s` });
      await run(WriteFile, { uri: "resource://notes/trip.md", text: "# Trip\n" });
      jobs[user] = (
        (await run(ExportSlowly, { batch: 1, delay_ms: 60_000 })) as { job: string }
      ).job;
      await run(ListExports);
    }
    const parts = (await h.api("runtime", "alice/notes", "parts")) as RuntimeParts;

    const env = h.env as unknown as Record<"RUNTIME" | "FRAGMENT", Namespace>;
    /** The names, of this person's, that the host's disk holds an object of. */
    const onDisk = (user: string) => {
      const files = new Set(
        readdirSync(data, { recursive: true }).map((f) => basename(String(f), ".sqlite")),
      );
      return [
        [env.RUNTIME, `${user}/notes`] as const,
        ...[...catalog.fragments.keys()].map((f) => [env.FRAGMENT, `${user}/notes/${f}`] as const),
      ].flatMap(([ns, name]) => (files.has(ns.idFromName(name).toString()) ? [name] : []));
    };
    const alices = onDisk("alice");
    expect(alices.length).toBeGreaterThan(3);
    expect(parts.objects.map((o) => o.name).sort()).toEqual(alices.sort());
    // the files of the engine's instances are named by ids of their own: by the job's id
    expect(parts.workflows).toHaveLength(1);
    expect(parts.workflows[0]?.instance).toContain(String(jobs.alice));
    expect(JSON.stringify(parts)).not.toContain("bob");
    expect(parts.unlisted).toEqual([]);
  } finally {
    await h.close();
  }
}, 30_000);
