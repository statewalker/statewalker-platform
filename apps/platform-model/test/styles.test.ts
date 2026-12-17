// The page's stylesheet: Tailwind generates the classes the fragments' client halves use, now that
// those halves are packages of the repository (statewalker-root#759, S10), not app folders.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { fragmentFolder } from "../scripts/build.ts";

const root = new URL("..", import.meta.url).pathname;

test("the page's CSS has the classes of a packaged fragment's client half", () => {
  // the files fragment's editor fills the viewport (its client half's own class); split here, or
  // Tailwind's automatic detection would find it in this file
  const client = readFileSync(`${fragmentFolder("system.files")}/client.ts`, "utf8");
  expect(client).toContain(["h-[calc(100dvh", "12rem)]"].join("-"));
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
  expect(css).toContain("calc(100dvh - 12rem)");
});
