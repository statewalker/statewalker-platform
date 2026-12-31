// @vitest-environment node
// The parts of the package (ADR package-names-and-boundaries): ./vault and ./styles import nothing of the
// package; ./connection imports the vault; the shell (src/shell/) imports them all. Each reaches
// another through its index.ts only, and only the shell uses React, DockView or the UI kit, so a
// client half that needs the connection does not load the shell.

import { readdirSync, readFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../src");

/** Each part, and the parts it may import. */
const BELOW: Record<string, string[]> = {
  vault: [],
  connection: ["vault"],
  styles: [],
  shell: ["vault", "connection", "styles"],
  "": ["vault", "connection", "shell"],
};
const UI =
  /^(react|react-dom|dockview-react|@statewalker\/(core\.ui\.view-shadcn|webrun-views-react))(\/|$)/;

const partOf = (path: string) => (path.includes("/") ? (path.split("/")[0] ?? "") : "");

/** What breaks the layering when `path` imports `spec`. */
function violation(path: string, spec: string): string[] {
  const part = partOf(path);
  if (!spec.startsWith(".")) {
    if (spec.startsWith("@statewalker/core.shell.browser"))
      return [`${path} imports its own package by name (${spec})`];
    return part !== "shell" && UI.test(spec) ? [`${path} imports ${spec}: only the shell`] : [];
  }
  const target = posix.join(posix.dirname(path), spec).replace(/\.js$/, ".ts");
  const into = partOf(target);
  if (into === part) return [];
  if (!BELOW[part]?.includes(into)) return [`${path} imports ${target}: ${into} is not below it`];
  return target === `${into}/index.ts` ? [] : [`${path} imports ${target}: not its index.ts`];
}

const importsOf = (text: string) =>
  [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)"([^"]+)"/g)].map((m) => m[1] ?? "");

describe("the layering of the shell, the connection and the vault", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => f.split("\\").join("/"));

  it("reads every part", () => {
    expect([...new Set(files.map(partOf))].sort()).toEqual([
      "",
      "connection",
      "shell",
      "styles",
      "vault",
    ]);
  });

  it("holds in the sources", () => {
    expect(
      files.flatMap((f) =>
        importsOf(readFileSync(join(SRC, f), "utf8")).flatMap((spec) => violation(f, spec)),
      ),
    ).toEqual([]);
  });

  it.each([
    ["vault/vault.ts", "../connection/index.js", "not below it"],
    ["connection/platform.ts", "../shell/index.js", "not below it"],
    ["connection/storages.ts", "../vault/vault.js", "not its index.ts"],
    ["connection/platform.ts", "react", "only the shell"],
    ["vault/vault.ts", "@statewalker/core.ui.view-shadcn", "only the shell"],
    ["styles/index.ts", "react", "only the shell"],
    ["shell/page.tsx", "@statewalker/core.shell.browser/vault", "its own package by name"],
  ])("fails when %s imports %s", (path, spec, message) => {
    expect(violation(path, spec)).toEqual([expect.stringContaining(message)]);
  });
});
