// On plain Node, which has no Worker Loader: the settings are read, and the view and the preview say
// that the Worker does not run there.

import { expect, test } from "vitest";
import { webApp } from "../src/web-app.js";
import { devVars, readConfig } from "../src/wrangler.js";
import { settings, start } from "./app.js";

test("a project with a Worker is known on plain Node, which does not run it", async () => {
  const { make, on, ask } = await start({
    "wrangler.json": settings(),
    "src/worker.ts": "export default { fetch: () => new Response('') };",
  });
  expect(await make()).toEqual([]);
  expect(await on.readWorker({})).toMatchObject({
    host: "none",
    main: "src/worker.ts",
    why: "host-none",
    problem: "This host can't run the Worker of a project",
  });
  expect((await ask("/")).status).toBe(503);
  await expect(on.readLog({ project: "none" })).rejects.toMatchObject({ code: "not-found" });
});

test("wrangler's settings, as they run here", () => {
  const read = (its: object) => readConfig(JSON.stringify(its));
  expect(
    read({
      main: "./src/a.ts",
      compatibility_date: "2999-01-01",
      compatibility_flags: ["nodejs_compat"],
      durable_objects: {
        bindings: [
          { name: "A", class_name: "Room" },
          { name: "B", class_name: "Room" },
          { name: "C", class_name: "Other", script_name: "another" },
        ],
      },
      assets: {
        directory: "./dist/",
        binding: "ASSETS",
        not_found_handling: "single-page-application",
      },
      observability: { enabled: true },
      queues: { producers: [] },
    }),
  ).toEqual({
    missing: ["The Durable Object C of another Worker", '"queues"'],
    config: {
      main: "src/a.ts",
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat"],
      objects: [
        { binding: "A", className: "Room" },
        { binding: "B", className: "Room" },
      ],
      classes: ["Room"],
      assets: { directory: "dist", binding: "ASSETS", singlePage: true },
      vars: {},
    },
  });
  for (const wrong of [
    { main: "a.ts", durable_objects: { bindings: [{ name: "A", class_name: "a b" }] } },
    { main: "a.ts", assets: { directory: "../other" } },
  ])
    expect(read(wrong).error).toBeTruthy();
  // only files, with no Worker
  expect(read({ assets: { directory: "public" } })).toEqual({ missing: [] });
});

test(".dev.vars, as wrangler reads it", () => {
  expect(devVars("# keys\nA=1 # one\nexport B = 'x # y'\nC=\"\"\nbad line\nD=a=b\r\n")).toEqual({
    A: "1",
    B: "x # y",
    C: "",
    D: "a=b",
  });
});

test("a new web app has a name that npm and wrangler take, whatever the project's is", () => {
  const names = (name: string) => {
    const files = webApp(name);
    const of = (file: string) => JSON.parse(files[file] ?? "").name;
    return [of("package.json"), of("wrangler.json"), of(".project/manifest.json")];
  };
  expect(names("Guest Book")).toEqual(["guest-book", "guest-book", "Guest Book"]);
  expect(names("Café 2")).toEqual(["cafe-2", "cafe-2", "Café 2"]);
  expect(names("本")).toEqual(["web-app", "web-app", "本"]);
});
