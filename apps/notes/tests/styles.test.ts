// The page's stylesheet: Tailwind generates the classes the fragments' client halves use, now that
// those halves are packages of the repository (statewalker-root#759, S10), not app folders.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { fragmentFolder } from "../scripts/build.ts";

const root = new URL("..", import.meta.url).pathname;

test("the page's CSS has the classes of a packaged fragment's client half", () => {
  // the files fragment's editor is at least 16rem high (its client half's own class); split here,
  // or Tailwind's automatic detection would find it in this file
  const client = readFileSync(`${fragmentFolder("system.files")}/client.ts`, "utf8");
  expect(client).toContain(["min", "h", "64"].join("-"));
  const css = execFileSync(
    `${root}node_modules/.bin/tailwindcss`,
    ["-i", `${root}web/styles.css`],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  expect(css).toContain(`.${["min", "h", "64"].join("-")} {`);
});

test("every folder the page's CSS scans exists", () => {
  // Tailwind skips a missing `@source` silently, and the page loses that folder's classes (the gate
  // of statewalker-platform#280: webrun-views-react's, once the app no longer linked it)
  const css = readFileSync(`${root}web/styles.css`, "utf8");
  const sources = [...css.matchAll(/^@source "([^"*]+)[^"]*";/gm)].map((m) => m[1] ?? "");
  expect(sources.length).toBeGreaterThan(2);
  expect(sources.filter((s) => !existsSync(new URL(s, `file://${root}web/`)))).toEqual([]);
});
