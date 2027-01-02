// The kitchen sink's part of the cross-host scenario: its fragments used together, on the sample
// files its page writes into a new workspace. Each step crosses fragments: an offer in Word is read,
// changed and has versions; a web app is tested, built and committed; a folder is copied to another
// storage; a script runs; the search finds what is in all of it. Then all is still there after the
// host restarted.

import { existsSync, readFileSync } from "node:fs";
import { Subscriber } from "@statewalker/core.host/testing";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { dialogsView } from "@statewalker/system.workbench/api";
import { kitchenSinkApp } from "../application.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };
import { root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the commands' answers, as JSON
type Json = any;

export const RT = "alice/kitchen-sink";
const NOTES = "resource://notes";
const OFFER = `${NOTES}/documents/roof-offer.docx`;

const same = (what: string, found: unknown, expected: unknown) => {
  if (JSON.stringify(found) !== JSON.stringify(expected))
    throw new Error(`${what}: ${JSON.stringify(found)}, not ${JSON.stringify(expected)}`);
  console.log(`   ${what}`);
};

/** Asks again until `done` says yes. */
async function until<T>(what: string, ask: () => Promise<T>, done: (found: T) => boolean) {
  const end = Date.now() + 60_000;
  for (;;) {
    const found = await ask();
    if (done(found)) return found;
    if (Date.now() > end) throw new Error(`${what}: still ${JSON.stringify(found).slice(0, 500)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export async function kitchenSinkSteps({
  api,
  restart,
  connect,
}: Pick<HostRun, "api" | "restart" | "connect">) {
  const run = (id: string, args: object = {}): Promise<Json> => api("runtime", RT, "run", id, args);

  console.log("\nEvery fragment in one workspace, with the sample files");
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: kitchenSinkApp.id });
  const { fragments } = await run("system.fragments/list");
  const present = new Set(fragments.map((f: Json) => f.id));
  same(
    `${kitchenSinkApp.fragments.length} fragments run`,
    kitchenSinkApp.fragments.filter((id) => !present.has(id)),
    [],
  );
  for (const path of samples)
    await run("system.files/write", {
      uri: `${NOTES}/${path}`,
      base64: readFileSync(`${root}web/assets/samples/${path}`).toString("base64"),
    });

  console.log("\nDocuments: read, changed, and their versions");
  for (const [path, words] of [
    ["documents/roof-offer.docx", "insulation"],
    ["documents/budget.xlsx", "roof"],
    ["documents/plan.pptx", "cabin"],
    ["documents/stove-manual.pdf", "stove"],
  ] as const) {
    const { markdown } = await run("system.files/read-document", { uri: `${NOTES}/${path}` });
    if (!markdown.toLowerCase().includes(words)) throw new Error(`${path} is read as: ${markdown}`);
    console.log(`   ${path} is read as text`);
  }
  await run("org.statewalker.doc-versions/save", { uri: OFFER });
  await run("system.files/edit-document", {
    uri: OFFER,
    edits: [{ do: "replace", old: "30 April", new: "15 May" }],
  });
  await run("org.statewalker.doc-versions/save", { uri: OFFER });
  const versions = async () =>
    (await run("org.statewalker.doc-versions/versions", { uri: OFFER })).versions.length;
  same("the offer changed in place has two versions", await versions(), 2);

  console.log(
    "\nPDF tools: two PDFs joined, pages taken out, drawn, made smaller, blacked out and protected, the sources as they were",
  );
  const manual = `${NOTES}/documents/stove-manual.pdf`;
  const size = async () => (await run("system.files/stat", { uri: manual })).size;
  const before = await size();
  const joined = await run("org.statewalker.pdf-tools/merge", { files: [manual, manual] });
  const half = await run("org.statewalker.pdf-tools/arrange", {
    file: joined.uri,
    pages: `1-${joined.pages / 2}`,
    turn: 90,
  });
  same("half of two manuals is one", half.pages * 2, joined.pages);
  const { markdown } = await run("system.files/read-document", { uri: half.uri });
  if (!markdown.toLowerCase().includes("stove")) throw new Error(`It is read as: ${markdown}`);
  const parts = await run("org.statewalker.pdf-tools/split", { file: half.uri });
  same("split by page", parts.files.length, half.pages);
  const drawn = await run("org.statewalker.pdf-tools/to-pictures", { file: half.uri });
  same("a picture of each page", drawn.files.length, half.pages);
  const album = await run("org.statewalker.pdf-tools/from-pictures", { files: drawn.files });
  const less = await run("org.statewalker.pdf-tools/compress", { file: album.uri, level: "small" });
  same("the pictures are a PDF, made smaller", less.after < less.before, true);
  const black = await run("org.statewalker.pdf-tools/redact", { file: half.uri, words: ["stove"] });
  const rest = await run("system.files/read-document", { uri: black.uri });
  same(
    "a word blacked out is not in the file",
    [black.found > 0, black.pages, /stove/i.test(rest.markdown)],
    [true, half.pages, false],
  );
  const order = `${NOTES}/documents/sweep-order.pdf`;
  const { fields } = await run("org.statewalker.pdf-tools/read-form", { file: order });
  same("the fields of a form", fields.length, 7);
  const filled = await run("org.statewalker.pdf-tools/fill-form", {
    file: order,
    answers: { name: "Ольга Hill", service: "Sweep the chimney", report: true },
    fixed: true,
  });
  const sent = await run("org.statewalker.pdf-tools/sign", {
    file: filled.uri,
    picture: `${NOTES}/documents/cabin.png`,
    areas: [{ page: 1, left: 330, top: 530, width: 200, height: 55 }],
  });
  const letter = await run("system.files/read-document", { uri: sent.uri });
  same("a form filled in and signed is read", /Ольга Hill/.test(letter.markdown), true);
  // a dialog asks for a password, and no command takes one
  const tab = new Subscriber("tab", await connect(RT));
  const asked = async (command: string, file: string, values: object) => {
    const made = run(command, { file });
    await tab.until(() => tab.model(dialogsView("alice"))?.dialog);
    const { id } = tab.model(dialogsView("alice")).dialog;
    await tab.act(dialogsView("alice"), "answer", { id, choice: "ok", values });
    return (await made).uri;
  };
  const secret = { password: "fjord 7", again: "fjord 7", print: true, copy: true };
  const closed = await asked("org.statewalker.pdf-tools/protect", half.uri, secret);
  const refusal = await run("org.statewalker.pdf-tools/split", { file: closed }).catch(String);
  same("a protected PDF is not read", /protected/.test(String(refusal)), true);
  const open = await asked("org.statewalker.pdf-tools/unprotect", closed, secret);
  const again = await run("system.files/read-document", { uri: open });
  same("its copy without the password is", again.markdown, markdown);
  same("the manual is as it was", await size(), before);

  console.log("\nPicture tools: converted, cut, a part hidden, marked, the picture as it was");
  const cabin = `${NOTES}/documents/cabin.png`;
  const bytes = async (uri: string) => (await run("system.files/stat", { uri })).size;
  const was = await bytes(cabin);
  const tool = (name: string, args: object) => run(`org.statewalker.image-tools/${name}`, args);
  const web = await tool("convert", { files: [cabin], format: "webp", width: 64 });
  const square = await tool("edit", { file: cabin, shape: "1:1", turn: 90 });
  same("a square of it", square.width, square.height);
  const areas = [{ left: 0, top: 0, width: 20, height: 20 }];
  const hidden = await tool("hide", { file: square.uri, areas });
  const all = await tool("watermark", { files: [web.files[0].uri, hidden.uri], text: "© Ольга" });
  same("each marked, in a folder", [all.files.length, all.left], [2, undefined]);
  const photos = await tool("convert", { files: [cabin, hidden.uri], format: "jpeg" });
  const plain = await tool("clean", { files: photos.files.map((f: Json) => f.uri) });
  same("photos of them, without the camera's words", plain.files.length, 2);
  same("the picture is as it was", await bytes(cabin), was);

  console.log("\nDocument tools: a text as PDF and Word, three documents joined into one");
  const welcome = `${NOTES}/welcome.md`;
  const wrote = (name: string, args: object) => run(`org.statewalker.document-tools/${name}`, args);
  const text = (uri: string) => run("system.files/read-document", { uri });
  const printed = await wrote("convert", { files: [welcome] });
  const pdfText = (await text(printed.files[0].uri)).markdown;
  same("the welcome as a PDF", /A budget in Excel/.test(pdfText), true);
  const word = await wrote("convert", { files: [printed.files[0].uri], format: "docx" });
  const sources = [welcome, `${NOTES}/documents/budget.xlsx`, `${NOTES}/documents/plan.pptx`];
  const book = await wrote("join", { files: sources, name: "All of it", contents: true });
  same("joined with a table of contents", /Contents/.test((await text(book.uri)).markdown), true);
  const back = await wrote("convert", { files: [word.files[0].uri, book.uri], format: "md" });
  same("and back to Markdown, in a folder", [back.files.length, back.left], [2, undefined]);

  if (existsSync(`${root}shipped/org.statewalker.ocr/manifest.json`)) {
    console.log("\nA scan made searchable: its text recognized, and laid over it");
    const scan = `${NOTES}/documents/minutes.pdf`;
    const fixture = "../../../fragments/org.statewalker.pdf/tests/hosts/fixtures/minutes.pdf";
    const base64 = readFileSync(new URL(fixture, import.meta.url)).toString("base64");
    await run("system.files/write", { uri: scan, base64 });
    const { job, pages } = await run("org.statewalker.pdf-tools/make-searchable", { file: scan });
    same("its scanned pages", pages, 1);
    let its: Json;
    do {
      await new Promise((r) => setTimeout(r, 500));
      its = await run("system.jobs/get", { job });
    } while (its.ended === undefined);
    same("the job ended well", [its.status, its.error], ["complete", undefined]);
    // a word of the scan is found in the copy itself, and blacked out there
    const clean = await run("org.statewalker.pdf-tools/redact", {
      file: `${NOTES}/documents/minutes, searchable.pdf`,
      words: ["keeper"],
      look: true,
    });
    same("a word of the scan is found", clean.found > 0, true);
  }

  if (existsSync(`${root}shipped/org.statewalker.transcripts/manifest.json`)) {
    console.log("\nA recording transcribed by the speech model, as a text and as subtitles");
    const talk = `${NOTES}/documents/talk.m4a`;
    const sound = "../../../fragments/org.statewalker.transcripts/tests/fixtures/speech.m4a";
    const base64 = readFileSync(new URL(sound, import.meta.url)).toString("base64");
    await run("system.files/write", { uri: talk, base64 });
    const made = async (format: string) => {
      const { job } = await run("org.statewalker.transcripts/transcribe", { file: talk, format });
      let its: Json;
      do {
        await new Promise((r) => setTimeout(r, 500));
        its = await run("system.jobs/get", { job });
      } while (its.ended === undefined);
      same("the job ended well", [its.status, its.error], ["complete", undefined]);
      return (await run("system.files/read", { uri: its.output.uri })).text as string;
    };
    const began = Date.now();
    const said = await made("md");
    console.log(`   11 seconds heard in ${((Date.now() - began) / 1000).toFixed(1)}`);
    const words = said.toLowerCase().replace(/[^a-z ]/g, "");
    same("what is said", /ask not what your country can do for you/.test(words), true);
    same("the same as subtitles", /^1\n00:00:0/.test(await made("srt")), true);

    console.log("\nAnother one, which nobody transcribes: the search hears it in the background");
    const other = `${NOTES}/documents/address.mp3`;
    const mp3 = "../../../fragments/org.statewalker.transcripts/tests/fixtures/speech.mp3";
    await run("system.files/write", {
      uri: other,
      base64: readFileSync(new URL(mp3, import.meta.url)).toString("base64"),
    });
    let hit: Json;
    for (let n = 0; !hit && n < 120; n++) {
      await new Promise((r) => setTimeout(r, 500));
      const { results } = await run("org.statewalker.search/search", { query: "fellow Americans" });
      hit = results.find((its: Json) => its.uri === other);
    }
    same("a word said in it is found, at its time", [hit?.title, hit?.time], ["0:00", 0]);
    const read = (await run("system.files/read-document", { uri: other })).markdown;
    same("and it is read in sections", read.startsWith("## 0:00\n"), true);
  }

  console.log("\nA project: tested, built, committed");
  const project = `${NOTES}/web`;
  const tests = await run("org.statewalker.build-tests/run", { project: "web" });
  same("its tests pass", [tests.passed, tests.failed], [4, 0]);
  const { builds } = await run("org.statewalker.build/build", { project: "web" });
  same(
    "its builds have no problem",
    builds.filter((b: Json) => b.state !== "ok"),
    [],
  );
  await run("org.statewalker.git/init", { project });
  await run("org.statewalker.git/commit", { project, message: "The web app" });
  const log = async () =>
    (await run("org.statewalker.git/log", { project })).commits.map((c: Json) => c.message.trim());
  same("its history has the commit", await log(), ["The web app"]);

  console.log("\nA script runs in a Worker of its own");
  await run("org.statewalker.build/build", { project: "tools" });
  const script = await run("org.statewalker.scripts/run", {
    project: "tools",
    file: "visits.ts",
    input: ["Alice", "Bob", "Alice"],
  });
  same("it ends well", script.state, "ok");

  console.log("\nData files asked in SQL: a table of numbers joined with a tab of the budget");
  const { rows } = await run("org.statewalker.sql-tables/query", {
    files: [`${NOTES}/data/temperatures.csv`, `${NOTES}/documents/budget.xlsx`],
    sql: `select count(*), (select sum(Spent) from Budget where Item <> 'Total') from temperatures`,
  });
  same("months, and what was spent", rows, [[12, 13030]]);

  console.log("\nA page made of queries, read with no page open: the budget of one work");
  const { content } = await run("org.statewalker.sql-pages/read", {
    file: `${NOTES}/documents/budget.sql`,
    choices: { item: "Roof" },
  });
  same(
    "its parts",
    content.map((b: Json) => b.type),
    ["title", "choice", "number", "number", "number", "chart", "table", "link"],
  );
  same(
    "planned, spent and left",
    content.flatMap((b: Json) => b.numbers?.map((n: Json) => n.value) ?? []),
    [12600, 3780, 8820],
  );

  console.log("\nA page that takes input, and a form of it that changes the data");
  await run("org.statewalker.build/build", { project: "tools" });
  const supplies = async (choices: object) => {
    const page = await run("org.statewalker.sql-pages/read", {
      file: `${NOTES}/tools/supplies.sql`,
      choices,
    });
    const of = (type: string) => page.content.filter((b: Json) => b.type === type);
    return { table: of("table")[0].rows, form: of("form")[0], problems: of("problem") };
  };
  const { table: second, form, problems } = await supplies({ page: 3 });
  same("the third page of twelve supplies", [second.length, problems], [2, []]);
  const added = await run("org.statewalker.scripts/run", {
    project: form.project,
    file: form.action,
    input: { item: "Brass nails", room: "Kitchen", amount: 30 },
  });
  same("its action ran", [added.state, added.answer], ["ok", '"Brass nails: added."']);
  const { table: found } = await supplies({ search: "NAILS" });
  same("the search finds the new row", found, [
    ["Brass nails", "Kitchen", 30, "no"],
    ["Roof nails", "Roof", 500, "no"],
  ]);

  console.log("\nA site of notebooks that ask the same tables");
  const figures = `${NOTES}/figures`;
  const write = (path: string, text: string) =>
    run("system.files/write", { uri: `${figures}/${path}`, text });
  // no packages in it: nothing is fetched here
  const builders = [{ id: "org.statewalker.build-notebooks", packages: "cdn" }];
  await write(".project/manifest.json", JSON.stringify({ name: "figures", builders }));
  await write("days.csv", "day,sold\n1,20\n2,22\n");
  await write(
    "index.md",
    "# Sold\n\n```sql save\nselect sum(sold) from days\n```\n\n```sql\nfrom days\n```\n",
  );
  const { builds: made } = await run("org.statewalker.build/build", { project: "figures" });
  same("its build has no problem", [made[0]?.state, made[0]?.problems ?? 0], ["ok", 0]);
  const out = `${figures}/build`;
  const { text: cells } = await run("system.files/read", { uri: `${out}/index.html.js` });
  const answer = /saved\("\.\/([^"]+)"/.exec(cells)?.[1];
  const { text: saved } = await run("system.files/read", { uri: `${out}/${answer}` });
  same("an answer saved in it", JSON.parse(saved).rows, [[42]]);
  const engine = await run("system.files/stat", { uri: `${out}/_sql/duckdb.wasm.gzip` });
  same("and the engine, for what a page asks", engine.exists, true);

  console.log("\nA folder kept the same on another storage");
  await run("system.files/mount", { name: "backup", backend: "sqlite", root: "backup" });
  await run("org.statewalker.folder-sync/pair", {
    a: `${NOTES}/cabin`,
    b: "resource://backup/cabin",
    create: true,
  });
  const read = async (uri: string) =>
    (await run("system.files/read", { uri }).catch(() => ({ text: "" }))).text as string;
  const copy = "resource://backup/cabin/diary.md";
  await until(
    "the copy",
    () => read(copy),
    (text) => text.includes("Diary of the cabin"),
  );
  await run("system.files/write", { uri: copy, text: "# Diary of the cabin\n\nA zephyr came.\n" });
  await until(
    "the change",
    () => read(`${NOTES}/cabin/diary.md`),
    (t) => t.includes("zephyr"),
  );
  console.log("   copied, and a change of the copy comes back");

  console.log("\nThe search finds it all");
  const find = async (query: string) => {
    const { results } = await run("org.statewalker.search/search", { query });
    return JSON.stringify(results);
  };
  await run("org.statewalker.search/reindex");
  await until(
    "the changed diary",
    () => find("zephyr"),
    (found) => found.includes("diary.md"),
  );
  await until(
    "the changed offer",
    () => find("15 May"),
    (found) => found.includes("offer.docx"),
  );
  console.log("   the changed diary, and the offer in Word");

  await restart();
  console.log("\nAfter a restart");
  same(
    "the versions, the history and the copy are there",
    [await versions(), await log(), (await read(copy)).includes("zephyr")],
    [2, ["The web app"], true],
  );
}
