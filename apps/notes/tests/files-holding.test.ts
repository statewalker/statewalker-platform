// statewalker/statewalker-platform#202: the secrets e2e search failed with EACCES on a folder another
// user made in the temporary folder during the launch.
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { filesHolding } from "./support/files-holding.js";

describe("filesHolding", () => {
  it("skips a folder it cannot read and still finds the key elsewhere", () => {
    const root = mkdtempSync(join(tmpdir(), "files-holding-"));
    const locked = join(root, "systemd-private-x-phpsessionclean.service-y");
    mkdirSync(locked);
    writeFileSync(join(root, "found.txt"), "the key: s3cret");
    // As a folder owned by root reads to the runner's user (chmod does not stop root itself).
    const readdir = (path: string) => {
      if (path === locked)
        throw Object.assign(new Error(`EACCES: permission denied, scandir '${path}'`), {
          code: "EACCES",
        });
      return readdirSync(path);
    };
    expect(filesHolding(root, "s3cret", { readdir })).toEqual([join(root, "found.txt")]);
  });
});
