// Files of map tiles as layers, and an MBTiles file turned into a PMTiles file.

import type { JobInfo } from "@statewalker/core.sdk";
import jobs from "@statewalker/system.jobs";
import { GetJob } from "@statewalker/system.jobs/api";
import { describe, expect, it } from "vitest";
import { wordsIn } from "../src/archives.js";
import { application } from "./application.js";
import files from "./tiles.json" with { type: "json" };

const at = (path: string) => `resource://notes/${path}`;
const [VECTOR, PICTURES, TURNED] = [
  at("maps/town.mbtiles"),
  at("maps/air.mbtiles"),
  at("maps/town.pmtiles"),
];
async function maps() {
  const its = await application([jobs]);
  await its.bytes(VECTOR, files.vector);
  await its.bytes(PICTURES, files.pictures);
  const ended = async (job: string) => {
    for (let n = 0; n < 400; n++) {
      const its_ = (await its.app.run(GetJob, { job })) as JobInfo;
      if (its_.ended !== undefined) return its_;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("The job does not end");
  };
  return { ...its, ended };
}

describe("a file of map tiles", () => {
  it("is a layer with the tiles it holds", async () => {
    const { open, seen, ask } = await maps();
    expect(await open(VECTOR)).toMatchObject({
      ...{ deepest: 2, box: [-10, 40, 30, 60], points: 0 },
      made: { pictures: false, layers: ["water"], from: 0, credits: "© Somebody" },
    });
    for (const place of ["0/0/0", "2/1/3", "2/0/0"])
      expect(await seen(place, VECTOR)).toEqual([{ layer: "water", type: 1, at: place }]);
    const { tiles } = await open(VECTOR);
    // the place that has none
    expect((await ask("alice", `${tiles}/2/3/0`)).status).toBe(204);
  });

  it("may hold pictures", async () => {
    const { open, ask } = await maps();
    const { tiles, made } = await open(PICTURES);
    expect(made).toMatchObject({ pictures: true, layers: [] });
    const response = await ask("alice", `${tiles}/1/1/1`);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await response.arrayBuffer()).subarray(1, 4)).toEqual(
      new TextEncoder().encode("PNG"),
    );
  });

  it("is shown to those alone who may read it, and keeps its address when it moves", async () => {
    const { open, ask, move, seen } = await maps();
    const { tiles } = await open(VECTOR);
    expect((await ask("bob", `${tiles}/0/0/0`)).status).toBeGreaterThanOrEqual(403);
    await move(VECTOR, at("other.mbtiles"));
    expect((await open(at("other.mbtiles"))).tiles).toBe(tiles);
    expect(await seen("0/0/0", at("other.mbtiles"))).toHaveLength(1);
  });

  it("is another one when it was written anew", async () => {
    const { open, bytes } = await maps();
    const before = await open(VECTOR);
    await new Promise((r) => setTimeout(r, 5));
    await bytes(VECTOR, files.pictures);
    const after = await open(VECTOR);
    expect(after.rev).not.toBe(before.rev);
    expect(after.made?.pictures).toBe(true);
  });

  it("says what it is, and has no shapes to change", async () => {
    const { run } = await maps();
    expect(await run.describeLayer({ file: VECTOR })).toMatchObject({
      count: 0,
      tiles: { kind: "vector", from: 0, to: 2, layers: ["water"], name: "Trial" },
    });
    for (const edit of [
      run.findShapes({ file: VECTOR }),
      run.changeShapes({ file: VECTOR, remove: ["1"] }),
      run.undoShapes({ file: VECTOR }),
    ])
      await expect(edit).rejects.toMatchObject({ code: "only-tiles" });
  });

  it("is refused with a reason when it is broken", async () => {
    const { run, write, bytes } = await maps();
    await write("a text", at("a.mbtiles"));
    await expect(run.describeLayer({ file: at("a.mbtiles") })).rejects.toMatchObject({
      code: "no-tiles",
      data: { reason: "it is neither a PMTiles nor an MBTiles file" },
    });
    await bytes(at("b.mbtiles"), files.vector.slice(0, 4000));
    await expect(run.describeLayer({ file: at("b.mbtiles") })).rejects.toMatchObject({
      code: "no-tiles",
      data: { reason: "it is cut off" },
    });
  });
});

describe("turned into a PMTiles file", () => {
  it("has the same tiles", async () => {
    const { run, ended, seen, open, app } = await maps();
    const { job, file } = await run.turnTiles({ file: VECTOR });
    expect(file).toBe(TURNED);
    expect(await ended(job)).toMatchObject({ status: "complete" });
    expect((await open(TURNED)).made).toEqual((await open(VECTOR)).made);
    for (const place of ["0/0/0", "1/0/1", "2/1/3", "2/3/3"])
      expect(await seen(place, TURNED)).toEqual([{ layer: "water", type: 1, at: place }]);
    await expect(run.turnTiles({ file: VECTOR })).rejects.toMatchObject({ code: "exists" });
    const own = (await app.run({ id: "system.files/find-files" } as never, {} as never)) as {
      projects: { paths: string[] }[];
    };
    expect(own.projects.flatMap(({ paths }) => paths).filter((p) => p.includes(".part"))).toEqual(
      [],
    );
  });

  it("is told why it can't be", async () => {
    const { run, write } = await maps();
    await expect(run.turnTiles({ file: at("no.mbtiles") })).rejects.toMatchObject({
      code: "not-found",
    });
    await expect(run.turnTiles({ file: VECTOR, to: at("a.zip") })).rejects.toMatchObject({
      code: "not-pmtiles",
    });
    await write("a text", at("a.mbtiles"));
    await expect(run.turnTiles({ file: at("a.mbtiles") })).rejects.toMatchObject({
      code: "no-tiles",
    });
  });
});

it("names its makers in plain words, however long it takes to say them", () => {
  expect(wordsIn('<a href="x">&copy; A &amp; B</a><script>')).toBe("© A & B");
  const start = Date.now();
  wordsIn("<".repeat(10_000_000));
  expect(Date.now() - start).toBeLessThan(1000);
});
