// The image fragment on its own test application (statewalker-platform#338): the fragment and
// what it requires (system.files' FileContent, system.l10n's L10n), with system.workbench. Tested
// through the runtime: an image's metadata and its thumbnail as renditions (`resource+meta:`,
// `resource+thumb:`, the runtime's `open`), its viewer opened by system.files' Open, and a
// stranger refused.

import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import {
  type AnyFragment,
  command,
  commandToken,
  defineFragment,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { FilesInfo, OpenResource, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { IMAGE_VIEWER, ImageTools } from "../src/api.js";
import image from "../src/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
/** A real PNG, 4 × 2 red pixels. */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEElEQVR4nGP4z8AARwzIHABvqgf5gNwAKAAAAABJRU5ErkJggg==";
const PIC = "resource://notes/pic.png";

const AddDisk = commandToken("test.disk/add", { title: "Add a folder of the disk" });

async function imageRuntime(more: AnyFragment[] = []) {
  const app = await testApplication([l10n, workbench, files, image, ...more], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const open = (uri: string) => app.host.api("runtime", app.runtime, "open", uri) as Promise<Json>;
  return { app, run, open };
}

test("an image's metadata and its thumbnail, as renditions", async () => {
  const { run, open } = await imageRuntime();
  await run(WriteFile, { uri: PIC, base64: PNG });
  const meta = await open("resource+meta://notes/pic.png");
  expect(meta).toEqual({
    mime: "application/json",
    body: { format: "PNG", width: 4, height: 2 },
  });
  // a PNG is decoded and scaled into a JPEG
  const thumb = await open("resource+thumb://notes/pic.png?w=2");
  expect(thumb.mime).toBe("image/jpeg");
  const bytes = new Uint8Array(Object.values(thumb.body as Record<string, number>));
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);

  // the scenario's stand-in (a text "PNG 1024x768"): its size, and its thumbnail described
  await run(WriteFile, { uri: "resource://notes/big.png", text: "PNG 1024x768" });
  expect((await open("resource+meta://notes/big.png")).body).toEqual({
    format: "PNG",
    width: 1024,
    height: 768,
  });
  expect((await open("resource+thumb://notes/big.png?w=128")).body).toBe(
    "PNG 128x96 (from 1024x768)",
  );
}, 60_000);

test("an image opens in its viewer: its size, and the image by its uri, never its bytes", async () => {
  const { app, run } = await imageRuntime();
  await run(WriteFile, { uri: PIC, base64: PNG });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: PIC });
  await tab.until(() => tab.model(surfaceId)?.info);
  const model = tab.model(surfaceId);
  expect(model).toMatchObject({
    title: "pic.png",
    info: "PNG image, 4 × 2",
    uri: PIC,
    mime: "image/png",
    labels: {
      "viewer.loading": "Loading the image…",
      "viewer.failed": "The image could not be read.",
    },
  });
  // the bytes travel by reference: the page reads them through the content route
  // (statewalker-root#907, ADR surface-data-and-editor-races decision 2)
  expect(model.src).toBeUndefined();
  expect(JSON.stringify(model)).not.toContain("base64");
  expect(tab.components(surfaceId)).toContainEqual(
    expect.objectContaining({ id: "image", component: IMAGE_VIEWER }),
  );
  // a write to the file is a new revision: the page reads it again (gate pass 1, H1)
  const rev = model.rev;
  expect(typeof rev).toBe("string");
  await run(WriteFile, { uri: PIC, base64: PNG.replace(/gg==$/, "gA==") });
  await tab.until(() => tab.model(surfaceId)?.rev !== rev);
}, 60_000);

test("an image's details give its format, its dimensions and a preview; a list, none", async () => {
  const { run } = await imageRuntime();
  await run(WriteFile, { uri: PIC, base64: PNG });
  await run(WriteFile, { uri: "resource://notes/fake.png", text: "not an image" });
  const uris = [PIC, "resource://notes/fake.png", "resource://notes"];
  const { files } = await run(FilesInfo, { uris, detailed: true });
  expect(files).toEqual([
    {
      uri: PIC,
      statuses: [],
      fields: [
        { id: "org.statewalker.image/format", title: "Format", value: "PNG" },
        { id: "org.statewalker.image/dimensions", title: "Dimensions", value: "4 × 2" },
      ],
      preview: { uri: PIC, mime: "image/png" },
    },
  ]);
  expect((await run(FilesInfo, { uris })).files).toEqual([]);
}, 60_000);

test("a very large image gives its format and dimensions, its header alone read, and no preview", async () => {
  const dir = mkdtempSync(join(tmpdir(), "image-"));
  writeFileSync(join(dir, "huge.png"), Buffer.from(PNG, "base64"));
  truncateSync(join(dir, "huge.png"), 400 * 1024 * 1024);
  const addDisk = defineFragment({
    id: "test.disk",
    contributes: [
      command(AddDisk, async (ctx) => {
        await ctx.runtime.addMount({ name: "disk", files: { backend: "node", root: dir } });
        return {};
      }),
    ],
  });
  const { run } = await imageRuntime([addDisk]);
  await run(AddDisk);
  const before = process.memoryUsage().arrayBuffers;
  const { files } = await run(FilesInfo, { uris: ["resource://disk/huge.png"], detailed: true });
  expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(50 * 1024 * 1024);
  expect(files[0].fields.map((f: Json) => f.value)).toEqual(["PNG", "4 × 2"]);
  expect(files[0].preview).toBeUndefined();
  rmSync(dir, { recursive: true });
}, 60_000);

test("a stranger opens no image", async () => {
  const { app, run } = await imageRuntime();
  await run(WriteFile, { uri: PIC, base64: PNG });
  await expect(app.runAs("mallory", OpenResource, { uri: PIC })).rejects.toThrow();
}, 60_000);

test("the boxes drawn on a picture go to the command of another fragment, and to no other", async () => {
  const given: Json[] = [];
  const Take = commandToken("org.example.areas/take", { title: "Take" });
  const tools = [{ label: "Take", command: Take.id }];
  const taker = defineFragment({
    id: "org.example.areas",
    contributes: [
      command(Take, async (_, input) => void given.push(input)),
      provide(ImageTools, {
        level: "workspace",
        create: () => ({ tools: async (mime) => (mime === "image/png" ? tools : []) }),
      }),
    ],
  });
  const { app, run } = await imageRuntime([taker]);
  await run(WriteFile, { uri: PIC, base64: PNG });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(OpenResource, { uri: PIC });
  await tab.until(() => tab.model(surfaceId)?.tools?.length);
  expect(tab.model(surfaceId).tools).toEqual(tools);
  const areas = [{ left: 1, top: 0, width: 2, height: 1 }];
  await tab.act(surfaceId, "marked", { command: Take.id, areas });
  await tab.act(surfaceId, "marked", { command: WriteFile.id, areas });
  expect(given).toEqual([{ file: PIC, areas, choose: true }]);
}, 60_000);
