// Files dragged in the files application's page (statewalker-platform#580), run by `scripts/run.ts
// browser`: several entries at once, moved between storages (the runtime's database, memory, the
// browser's own); files and folders of the computer dropped on a folder of each storage, and again,
// where they clash; files dropped where nothing takes them. The drags are real ones: the mouse for
// the page's own entries, the browser's own drag events (CDP) with files on the disk for the rest.

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window and the runtime's answers
type Json = any;

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`drag: ${what}`);
}

const escaped = (path: string) => path.replace(/[%#?]/g, encodeURIComponent);

export async function dragChecks(page: Page, open: (query: string) => Promise<unknown>) {
  const RT = "dora/files";
  await open(`runtime=${RT}`);
  const run = (id: string, args: Json): Promise<Json> =>
    page.evaluate(([r, i, a]) => (window as Json).pm.call("runtime", r, "run", i, a), [
      RT,
      `system.files/${id}`,
      args,
    ] as const);
  const row = (path: string) =>
    page.locator(`[role=treeitem][data-uri="resource://${escaped(path)}"]`).first();
  const read = async (path: string) =>
    Buffer.from(
      (await run("download", { uri: `resource://${escaped(path)}` })).base64,
      "base64",
    ).toString();
  /** What a large file holds, as its SHA-256: a download answers only where its bytes are. */
  const hashed = (path: string): Promise<string> =>
    page.evaluate(
      async (uri) => {
        const bytes = await (window as Json).pm.content.read(uri);
        const hash = await crypto.subtle.digest("SHA-256", bytes ?? new Uint8Array());
        return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
      },
      `resource://${escaped(path)}`,
    );
  const names = async (path: string): Promise<string[]> =>
    (await run("list", { uri: `resource://${path}` })).entries.map((e: Json) => e.name).sort();
  const answer = async (choice: string) => {
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: choice, exact: true }).click();
    await dialog.waitFor({ state: "detached" });
  };

  await row("notes/welcome.md").waitFor();
  await run("mount-storage", { type: "memory", title: "Memory", mountPoint: "mem", values: {} });
  await run("mount-storage", { type: "browser", title: "Browser", mountPoint: "opfs", values: {} });
  const places = ["notes", "mem", "opfs"];
  for (const at of places)
    for (const file of ["one.md", "two #2.md", "set/in/a é.txt"])
      await run("write", { uri: `resource://${at}/from-${at}/${escaped(file)}`, text: file });

  // each storage's three entries go to the next one, by the mouse
  for (const [i, from] of places.entries()) {
    const to = places[(i + 1) % places.length] as string;
    await row(`${from}/from-${from}`).click();
    const [first, ...rest] = ["set", "one.md", "two #2.md"].map((n) =>
      row(`${from}/from-${from}/${n}`),
    );
    await (first as Locator).click();
    for (const other of rest) await other.click({ modifiers: ["ControlOrMeta"] });
    // a drag takes the selection the page shows
    for (const each of [first, ...rest])
      await (each as Locator).and(page.locator('[aria-selected="true"]')).waitFor();
    await (rest[0] as Locator).dragTo(row(to));
    await answer("Move");
    await row(`${to}/two #2.md`).waitFor();
    check((await names(`${from}/from-${from}`)).length === 0, `${from} kept some`);
    for (const file of ["one.md", "two #2.md", "set/in/a é.txt"])
      check((await read(`${to}/${file}`)) === file, `${file} from ${from} to ${to}`);
    // out of the way of the next one's
    await run("delete", {
      uris: ["one.md", "two #2.md", "set"].map((n) => `resource://${to}/${escaped(n)}`),
      confirm: false,
    });
    await row(`${from}/from-${from}`).click();
  }
  console.log("   three entries at once, a folder too: database, memory, browser storage");

  const disk = mkdtempSync(join(tmpdir(), "files-drag-"));
  const cdp = await page.context().newCDPSession(page);
  const dropAt = async (paths: string[], x: number, y: number) => {
    const data = { items: [], files: paths.map((p) => join(disk, p)), dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"] as const)
      await cdp.send("Input.dispatchDragEvent", { type, x, y, data });
  };
  const dropOn = async (paths: string[], target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    check(box, "nothing to drop on");
    await dropAt(paths, box.x + box.width / 2, box.y + box.height / 2);
  };
  try {
    // more than one upload's worth, bytes that are no text
    const big = Buffer.alloc(9 * 1024 * 1024, Buffer.from([0, 255, 128, 10, 7]));
    mkdirSync(join(disk, "photos/2026/empty"), { recursive: true });
    writeFileSync(join(disk, "big.bin"), big);
    writeFileSync(join(disk, "plan #2 100%.txt"), "plan");
    writeFileSync(join(disk, "photos/2026/a.txt"), "photo");
    const local = ["big.bin", "plan #2 100%.txt", "photos"];
    for (const at of places) {
      await dropOn(local, row(at));
      await row(`${at}/photos`).waitFor();
      // the last upload may still be writing
      const whole = async () =>
        (await names(at)).includes("big.bin") &&
        (await hashed(`${at}/big.bin`)) === createHash("sha256").update(big).digest("hex");
      for (let i = 0; !(await whole()); i++) {
        check(i < 40, `big.bin in ${at}`);
        await page.waitForTimeout(250);
      }
      check((await read(`${at}/plan #2 100%.txt`)) === "plan", `the odd name, ${at}`);
      const inside = await names(`${at}/photos/2026`);
      check(inside.join() === "a.txt,empty", `the folder in ${at}: ${inside}`);
    }
    console.log("   files and folders of the computer, whole: database, memory, browser storage");

    // again: one question for all, and nothing is written over
    writeFileSync(join(disk, "plan #2 100%.txt"), "newer");
    await dropOn(local, row("mem"));
    await answer("Keep Both");
    await row("mem/plan #2 100% copy.txt").waitFor();
    check((await read("mem/plan #2 100%.txt")) === "plan", "the first plan was written over");
    check((await read("mem/plan #2 100% copy.txt")) === "newer", "the second plan");
    // on a file: beside it
    writeFileSync(join(disk, "beside.txt"), "beside");
    await dropOn(["beside.txt"], row("mem/big.bin"));
    await row("mem/beside.txt").waitFor();
    // where no view takes it: the browser does not open it in the page's place
    const url = page.url();
    await dropAt(["beside.txt"], 5, 5);
    await page.waitForTimeout(300);
    check(page.url() === url && (await row("mem/beside.txt").isVisible()), "the page went away");
    console.log("   a clash is asked about once; on a file, beside it; elsewhere, nothing");
  } finally {
    await cdp.detach();
    rmSync(disk, { recursive: true, force: true });
  }
}
