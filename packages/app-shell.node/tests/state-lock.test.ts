// statewalker/statewalker-platform#214: two launches with no `data` (parallel e2e files) ran their
// server halves on one shared state folder, and workerd failed with SQLITE_BUSY. A launch now
// claims the shared folder, and one that finds it held runs on a folder of its own.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claimState } from "../src/state-lock.mjs";

const shared = () => join(mkdtempSync(join(tmpdir(), "state-lock-")), "launch-state");

describe("claimState", () => {
  it("gives the shared folder to the first launch, and a folder of its own to the next", () => {
    const dir = shared();
    const first = claimState(dir);
    expect(first.dir).toBe(dir);
    const second = claimState(dir);
    expect(second.dir).not.toBe(dir);
    expect(existsSync(second.dir)).toBe(true);
    // Released, the shared folder is free again; the own folder is removed with its release.
    second.release();
    expect(existsSync(second.dir)).toBe(false);
    first.release();
    const third = claimState(dir);
    expect(third.dir).toBe(dir);
    third.release();
    expect(existsSync(dir)).toBe(true);
  });

  it("clears a claim whose process is gone for the next launch, one at a time", async () => {
    const dir = shared();
    const gone = spawn(process.execPath, ["-e", ""]);
    await new Promise((done) => gone.once("exit", done));
    claimState(dir).release(); // the folder made
    writeFileSync(join(dir, "launch.lock"), String(gone.pid));
    // The launch that meets the stale lock clears it and runs on a folder of its own; the next
    // takes the shared folder through the atomic create, and no other holds it meanwhile.
    const a = claimState(dir);
    expect(a.dir).not.toBe(dir);
    const b = claimState(dir);
    expect(b.dir).toBe(dir);
    const c = claimState(dir);
    expect(c.dir).not.toBe(dir);
    b.release();
    const d = claimState(dir);
    expect(d.dir).toBe(dir);
    for (const claim of [a, b, c, d]) claim.release();
  });
});
