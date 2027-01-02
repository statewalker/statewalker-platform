// Pictures and a PDF's scanned pages read as documents: Tesseract runs on them in a Worker (a thread
// here, tests/loader.ts), with the languages an application ships; the text is kept, and what gives
// none is not tried again and again. org.statewalker.pdf's tests/hosts/ run it on the hosts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide, type Workspace, withServer } from "@statewalker/core.sdk";
import filesRuntime from "@statewalker/system.files";
import { MarkdownAdapter, ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { documentOf, Unreadable } from "@statewalker/system.files/content";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, onTestFinished, test, vi } from "vitest";
import { ID, RECOGNIZE, RECOGNIZED_PAGES, TextRecognition } from "../src/api.js";
import runtimeHalf from "../src/index.js";
import { LIMITS } from "../src/limits.js";
import { server } from "../src/server.js";
import { type Asked, threads } from "./loader.js";
import { APPLICATION } from "./setup.js";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name));

/** A PDF whose every page is one JPEG picture, as a scanner makes. */
function scanned(pictures: Buffer[], [width, height] = [1240, 700]): Buffer {
  const objects: Buffer[] = [
    Buffer.from("<</Type/Catalog/Pages 2 0 R>>"),
    Buffer.from(
      `<</Type/Pages/Kids[${pictures.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]/Count ${pictures.length}>>`,
    ),
  ];
  const stream = (dict: string, data: Buffer) =>
    Buffer.concat([
      Buffer.from(`<<${dict}/Length ${data.length}>>\nstream\n`),
      data,
      Buffer.from("\nendstream"),
    ]);
  pictures.forEach((picture, i) => {
    objects.push(
      Buffer.from(
        `<</Type/Page/Parent 2 0 R/MediaBox[0 0 620 350]/Contents ${4 + i * 3} 0 R/Resources<</XObject<</I ${5 + i * 3} 0 R>>>>>>`,
      ),
      stream("", Buffer.from("q 620 0 0 350 0 0 cm /I Do Q")),
      stream(
        `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/DCTDecode`,
        picture,
      ),
    );
  });
  const parts = [Buffer.from("%PDF-1.7\n")];
  let at = 9;
  const table = objects.map((object, i) => {
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      object,
      Buffer.from("\nendobj\n"),
    ]);
    parts.push(part);
    at += part.length;
    return `${String(at - part.length).padStart(10, "0")} 00000 n \n`;
  });
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table.join("")}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}

/** The workspace of the application started last. */
let workspace: Workspace;

/** Reads `.scans`, PDFs of pictures only, as org.statewalker.pdf does. */
const scans = defineFragment({
  id: "org.statewalker.ocr.tests-scans",
  start: (ctx) => {
    workspace = ctx.workspace;
  },
  contributes: [
    provide(MarkdownAdapter, {
      level: "resource",
      extensions: [".scans"],
      create: (resource) => ({
        async document() {
          const found = await resource.mount.workspace
            .requireFor(TextRecognition, undefined)
            .read({ uri: resource.uri, kind: "pdf", pages: [1, 2, 3] });
          if (!found) throw new Unreadable("no-text");
          if (found.pending) throw new Unreadable("recognizing");
          return documentOf(
            found.pages.map(([page, paragraphs]) => ({
              key: `page-${page}`,
              title: `Page ${page}`,
              level: 1,
              place: { page },
              blocks: () => [],
              markdown: () => paragraphs.join("\n\n"),
            })),
          );
        },
      }),
    }),
  ],
});

async function app(
  { shipped = join(APPLICATION, "shipped"), ...how } = {} as {
    /** Its shipped files; "" for none. */
    shipped?: string;
    never?: (ask: Asked) => boolean;
    ends?: (ask: Asked) => boolean;
    disposes?: boolean;
    blocks?: number;
    settings?: Record<string, unknown>;
  },
) {
  const { loader, running, asked, most } = threads(how);
  const its = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      withServer(runtimeHalf, server),
      scans,
    ],
    {
      owner: "alice",
      bindings: { loader },
      ...(shipped ? { shipped } : {}),
      ...(how.settings ? { settings: how.settings } : {}),
    },
  );
  const write = (uri: string, bytes: Buffer) =>
    its.run(WriteFile, { uri, base64: bytes.toString("base64") });
  const read = async (uri: string): Promise<string> =>
    JSON.stringify(
      await its.run(ReadDocument, { uri }).catch((e) => ({ failed: e.data ?? String(e) })),
    );
  /** What is read once the recognition is done. */
  const done = (uri: string) =>
    vi.waitFor(
      async () => {
        const text = await read(uri);
        expect(text).not.toContain("recognizing");
        return text;
      },
      { timeout: 60_000, interval: 200 },
    );
  return { ...its, workspace, write, read, done, running, asked, most };
}

test("others are told how many pages are recognized", () => {
  expect(RECOGNIZED_PAGES).toBe(LIMITS.pages);
});

test("a picture is read in the background, then a document like any other", async () => {
  const { write, read, done, running, asked } = await app();
  for (const name of ["scan.png", "scan.jpg"]) {
    const uri = `resource://notes/${name}`;
    await write(uri, fixture(name));
    expect(await read(uri)).toContain("recognizing");
    const text = await done(uri);
    expect(text).toContain("The keeper reported that the lamp");
    expect(text).toContain("Visitors may climb the tower on Sundays");
  }
  // a thread ends a moment after it is told to
  await vi.waitFor(() => expect(running.size).toBe(0));
  // the same content elsewhere is known at once
  const count = asked.length;
  await write("resource://notes/copy.png", fixture("scan.png"));
  expect(await read("resource://notes/copy.png")).toContain("lighthouse");
  expect(asked).toHaveLength(count);
}, 90_000);

test("the pages of a PDF are read, in the language that fits", async () => {
  const { write, done, asked } = await app();
  const uri = "resource://notes/letters.scans";
  const page = fixture("scan-de.jpg");
  await write(uri, scanned([page, page, page]));
  const text = await done(uri);
  expect(text).toContain("für den Hafen");
  expect(text).toContain("Gäste müssen");
  expect(asked[0]?.languages.map(([name]) => name)).toEqual(["eng", "deu"]);
}, 90_000);

test("a page that gives no answer is read again by itself, then left without text; the others are read", async () => {
  // the Worker hangs on the second page, and is ended after its time
  const { time } = LIMITS;
  LIMITS.time = 8_000;
  onTestFinished(() => {
    LIMITS.time = time;
  });
  const page = fixture("scan.jpg");
  // the fourth is the second page again, by itself
  for (const [hangs, read] of [
    [[2], 3],
    [[2, 4], 2],
  ] as const) {
    let n = 0;
    const { write, done, running } = await app({ never: () => hangs.includes(++n as never) });
    await write("resource://notes/bad.scans", scanned([page, page, page]));
    const text = await done("resource://notes/bad.scans");
    expect(text.match(/The harbour committee/g)).toHaveLength(read);
    // a thread ends a moment after it is told to
    await vi.waitFor(() => expect(running.size).toBe(0));
  }
}, 90_000);

test("a file whose pages give no answer is given up after a few", async () => {
  const { time, bad } = LIMITS;
  Object.assign(LIMITS, { time: 1_500, bad: 1 });
  onTestFinished(() => void Object.assign(LIMITS, { time, bad }));
  const { write, done, asked } = await app({ never: () => true });
  const page = fixture("scan.jpg");
  await write("resource://notes/bad.scans", scanned([page, page, page]));
  expect(await done("resource://notes/bad.scans")).not.toContain("harbour");
  // the first with the file's language unknown, then the others until it fails, then by itself
  expect(asked.length).toBeLessThan(6);
}, 60_000);

test("a picture whose Worker ended, as with a host that stops, is tried again, a few times", async () => {
  let ended = 0;
  const { write, done } = await app({ ends: () => ended++ < 1 });
  await write("resource://notes/scan.png", fixture("scan.png"));
  expect(await done("resource://notes/scan.png")).toContain("lighthouse");

  const never = await app({ ends: () => true });
  await never.write("resource://notes/scan.png", fixture("scan.png"));
  expect(await never.done("resource://notes/scan.png")).toContain("not-text");
  expect(never.asked).toHaveLength(3);
}, 60_000);

test("several files read at once are recognized once each, by one job", async () => {
  const { write, read, done, asked } = await app();
  const uris = ["a.jpg", "b.jpg", "c.jpg"].map((name) => `resource://notes/${name}`);
  for (const [i, uri] of uris.entries())
    await write(uri, Buffer.concat([fixture("scan.jpg"), Buffer.from([i])]));
  await Promise.all(uris.map(read));
  for (const uri of uris) expect(await done(uri)).toContain("lighthouse");
  expect(asked).toHaveLength(3);
}, 60_000);

test("once a PDF's language is known, its pages are read several at a time, by its lanes", async () => {
  const { write, done, asked, most } = await app();
  const page = fixture("scan.jpg");
  await write("resource://notes/three.scans", scanned([page, page, page]));
  const text = await done("resource://notes/three.scans");
  expect(text.match(/The harbour committee/g)).toHaveLength(3);
  expect(asked.map((a) => a.languages.length)).toEqual([2, 1, 1]);
  expect(most()).toBe(2);
}, 60_000);

test("where a Worker holds up the server, pages are read one by one, and others are answered between", async () => {
  const page = fixture("scan.jpg");
  const pdf = scanned([page, page, page]);
  const held = await app({ disposes: false, blocks: 3_000 });
  await held.write("resource://notes/three.scans", pdf);
  await held.read("resource://notes/three.scans");
  let answered = 0;
  const others = setInterval(async () => {
    if (held.asked.length === 2 && (await held.read("resource://notes/three.scans"))) answered++;
  }, 50);
  expect((await held.done("resource://notes/three.scans")).match(/The harbour/g)).toHaveLength(3);
  clearInterval(others);
  expect(held.most()).toBe(1);
  expect(answered).toBeGreaterThan(0);

  // one that runs them elsewhere, as Cloudflare may
  const free = await app({ disposes: false });
  await free.write("resource://notes/three.scans", pdf);
  await free.done("resource://notes/three.scans");
  await free.write("resource://notes/again.scans", Buffer.concat([pdf, Buffer.from("\n")]));
  await free.done("resource://notes/again.scans");
  expect(free.most()).toBe(2);
}, 90_000);

test("two app runtimes don't end each other's Worker", async () => {
  const [one, two] = [await app(), await app()];
  const page = fixture("scan.jpg");
  await one.write("resource://notes/long.scans", scanned([page, page, page]));
  await one.read("resource://notes/long.scans");
  const uris = [0, 1, 2, 3].map((i) => `resource://notes/${i}.jpg`);
  for (const [i, uri] of uris.entries())
    await two.write(uri, Buffer.concat([page, Buffer.from([i])]));
  await Promise.all(uris.map(two.read));
  expect((await one.done("resource://notes/long.scans")).match(/The harbour/g)).toHaveLength(3);
  for (const uri of uris) expect(await two.done(uri)).toContain("lighthouse");
}, 90_000);

test("a PDF is read though a copy of it was taken for a picture", async () => {
  const { write, done } = await app();
  const pdf = scanned([fixture("scan.jpg")]);
  await write("resource://notes/wrong.png", pdf);
  expect(await done("resource://notes/wrong.png")).toContain("not-text");
  await write("resource://notes/right.scans", pdf);
  expect(await done("resource://notes/right.scans")).toContain("lighthouse");
}, 60_000);

test("a damaged picture has no text, and is not tried again", async () => {
  const { write, read, done, asked } = await app();
  const uri = "resource://notes/broken.png";
  await write(uri, fixture("scan.png").subarray(0, 500));
  expect(await done(uri)).toContain("not-text");
  const count = asked.length;
  expect(await read(uri)).toContain("not-text");
  expect(asked).toHaveLength(count);
}, 60_000);

test("nothing is recognized where it is turned off, or no language is shipped", async () => {
  for (const how of [{ settings: { [`${ID}/${RECOGNIZE}`]: false } }, { shipped: "" }]) {
    const { write, read, asked } = await app(how);
    await write("resource://notes/scan.png", fixture("scan.png"));
    expect(await read("resource://notes/scan.png")).toContain("not-on-this-host");
    expect(asked).toEqual([]);
  }
}, 60_000);

test("the places of lines are given when asked for, without reading again, or with reading turned off", async () => {
  const { write, done, asked, workspace } = await app();
  const uri = "resource://notes/letter.scans";
  const page = fixture("scan.jpg");
  await write(uri, scanned([page, page, page]));
  await done(uri);
  const count = asked.length;
  const file = { uri, kind: "pdf" as const, pages: [1, 2, 3] };
  const recognition = workspace.requireFor(TextRecognition, undefined);
  expect(await recognition.prepare(file)).toEqual({ waiting: 0 });
  expect(asked).toHaveLength(count);
  const [first, ...others] = await recognition.places({ ...file, pages: [2, 3] });
  expect(others).toHaveLength(1);
  const [n, lines = []] = first ?? [];
  expect(n).toBe(2);
  // on a page of 620 by 350 points, from its top down
  const feet = lines.map(({ at }) => at[5]);
  expect(feet).toEqual([...feet].sort((a, b) => b - a));
  for (const { at, words } of lines) {
    expect(at[4]).toBeGreaterThan(0);
    expect(at[4] + at[0]).toBeLessThan(620);
    expect(at[3]).toBeGreaterThan(5);
    expect(at[3]).toBeLessThan(40);
    expect(words[0]?.[1]).toBe(0);
  }
  expect(lines.map(({ words }) => words.map(([text]) => text).join(" ")).join("\n")).toContain(
    "The keeper reported that the lamp",
  );

  const off = await app({ settings: { [`${ID}/${RECOGNIZE}`]: false } });
  const picture = { uri: "resource://notes/scan.png", kind: "picture" as const };
  await off.write(picture.uri, fixture("scan.png"));
  const its = off.workspace.requireFor(TextRecognition, undefined);
  await vi.waitFor(async () => expect(await its.prepare(picture)).toEqual({ waiting: 0 }), {
    timeout: 60_000,
    interval: 200,
  });
  const [[, seen = []] = []] = await its.places({ ...picture, pages: [1] });
  for (const { at } of seen) expect(Math.max(at[4] + at[0], at[5] + at[3])).toBeLessThanOrEqual(1);
  expect(seen.length).toBeGreaterThan(3);
}, 90_000);
