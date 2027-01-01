// A builder that judges what the others built (`BuilderSpec.last`, a project's tests): it runs after
// the project's other builders, not at all when one of them failed, and its run ends between two
// tasks once the project changes, so what is left runs over the newer sources.

import { Subscriber } from "@statewalker/core.host/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { dialogsView } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { beforeEach, expect, test } from "vitest";
import { Build, Builder, type BuildInfo, BuildStatus, PROBLEMS, SOURCES } from "../src/api.js";
import { reportProblems } from "../src/builder.js";
import { RT, start, until } from "./app.js";
import { runs, UPPER } from "./stand-in.js";

const SITE = "resource://w/site";
const JUDGE = "org.example.judge";
/** What the judge saw: each file it judged, and whether the other builder had built it. */
const judged: string[] = [];
let waits = 0;
let finds = false;

beforeEach(() => {
  judged.length = 0;
  runs.clear();
  waits = 0;
  finds = false;
});

const judge = () => {
  const storage = new MemFilesApi();
  return defineFragment({
    id: JUDGE,
    contributes: [
      provide(Builder, {
        level: "workspace",
        create: () => ({
          id: JUDGE,
          title: "Judge",
          last: true,
          storage,
          pipeline: () => [
            {
              id: "judge",
              inputs: [SOURCES],
              outputs: ["judged", PROBLEMS],
              async run(ctx) {
                judged.push(`${ctx.key}:${runs.get(ctx.key) ?? 0}`);
                reportProblems(
                  ctx,
                  "judge",
                  finds
                    ? [{ builder: JUDGE, path: ctx.key, severity: "error", message: "wrong" }]
                    : [],
                );
                if (waits) await new Promise((r) => setTimeout(r, waits));
              },
            },
          ],
        }),
      }),
    ],
  });
};

async function project(files: Record<string, string>) {
  const app = await start(["w"], [judge()]);
  const write = (path: string, text: string) => app.write(app.alice, `${SITE}/${path}`, text);
  await write(
    ".project/manifest.json",
    JSON.stringify({ name: "site", builders: [JUDGE, { id: UPPER, delay: 50 }] }),
  );
  for (const [path, text] of Object.entries(files)) await write(path, text);
  const states = async () =>
    Object.fromEntries(
      (
        await app.ok<{ builds: BuildInfo[] }>(app.alice, BuildStatus, { project: "site" })
      ).builds.map((b) => [b.builder, b.state]),
    );
  const build = () => app.ok(app.alice, Build, { project: "site" });
  return { app, write, states, build };
}

test("it runs after the others: on Build, and after an edit", async () => {
  const { write, build } = await project({ "a.txt": "one" });
  await build();
  expect(judged).toEqual(["a.txt:1"]);
  await write("a.txt", "two");
  await until(async () => judged.length === 2);
  expect(judged[1]).toBe("a.txt:2");
});

test("it does not run while another builder fails, and runs once that is mended", async () => {
  const { write, states, build } = await project({ "a.txt": "ERROR" });
  await build();
  expect(await states()).toEqual({ [UPPER]: "failed", [JUDGE]: "idle" });
  expect(judged).toEqual([]);
  await write("a.txt", "mended");
  await until(async () => (await states())[JUDGE] === "ok");
  expect(judged).toEqual(["a.txt:2"]);
});

test("its run ends when the project changes; what is left runs in the next one", async () => {
  const files = Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`${n}.txt`, "one"]));
  const { write, states, build } = await project(files);
  waits = 150;
  const running = build();
  await until(async () => judged.length === 1);
  await write("5.txt", "two");
  await running;
  await until(async () => (await states())[JUDGE] === "ok" && judged.length >= 6);
  // the edited file was judged once, over what was built of its newer source
  expect(judged.filter((j) => j.startsWith("5.txt"))).toEqual(["5.txt:2"]);
});

test("what it finds is told as problems, not as a build that failed", async () => {
  const { app, write, build } = await project({ "a.txt": "one" });
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const said = () =>
    (
      (tab.model(dialogsView("alice")) as { notifications?: { message: string }[] } | undefined)
        ?.notifications ?? []
    ).map((n) => n.message);
  finds = true;
  await build();
  await tab.until(() => said().length > 0);
  expect(said()).toEqual(["site (Judge): 1 problem"]);
  finds = false;
  await write("a.txt", "two");
  await tab.until(() => said()[0] === "site (Judge): no problems");
  // in the place of the first
  expect(said()).toHaveLength(1);
});

test("a run ended by a change that another builder fails on waits for nothing after it", async () => {
  const { write, states, build } = await project({ "a.txt": "one", "b.txt": "one" });
  await build();
  // long enough that its other builder fails while it is on this file
  waits = 3000;
  await write("a.txt", "two");
  await until(async () => judged.length === 3);
  await write("b.txt", "ERROR");
  await until(async () => (await states())[UPPER] === "failed");
  expect((await states())[JUDGE]).toBe("running");
  await until(async () => (await states())[JUDGE] !== "running");
  // queued for the moment between the end of its run and what is made of it
  await until(async () => (await states())[JUDGE] === "idle");
  expect(judged).toHaveLength(3);
});
