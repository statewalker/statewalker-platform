// The commands on the fragment's test application, with the Worker its server part loads: what is
// made and where, what is asked of the person, who may do it, and what is refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { command, declare, defineFragment } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { FileActionsFor, NewDocument } from "@statewalker/system.files/api";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { AT, application, IN_WORKERD, PLAN } from "./application.js";
import { seenIn } from "./pdfs.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's data is any JSON
type Json = any;

test("new-document makes a PDF from Markdown, with the pictures beside it", async () => {
  const { app, read, running } = await application();
  const uri = `${AT}/report.pdf`;
  const made = (await app.run(NewDocument, {
    uri,
    markdown: `${PLAN}\n![gone](gone.png)\n`,
    paper: "letter",
    contents: true,
  })) as Json;
  expect(made.left).toEqual(["the picture gone.png (not found)"]);
  const seen = await seenIn(await read(uri));
  expect(seen).toMatchObject({
    title: "The plan",
    size: [612, 792],
    pictures: 1,
    outline: ["The plan", "  Steps"],
  });
  expect(seen.pages[0]).toContain("Contents The plan 2 Steps 2");
  await expect(app.run(NewDocument, { uri, markdown: "x" })).rejects.toMatchObject({
    code: "exists",
  });
  await expect.poll(() => running.size).toBe(0);
}, 60_000);

test("a document gets a new file beside it in each format, and stays as it is", async () => {
  const { run, read, textOf, names } = await application();
  const files = [`${AT}/plan.md`];
  expect(await run.convertDocuments({ files })).toEqual({ files: [{ uri: `${AT}/plan.pdf` }] });
  expect((await seenIn(await read(`${AT}/plan.pdf`))).pictures).toBe(1);
  await run.convertDocuments({ files, format: "pdf" });
  await run.convertDocuments({ files, format: "docx" });
  await run.convertDocuments({ files, format: "pptx" });
  expect(await names()).toEqual([
    "plan 2.pdf",
    "plan.docx",
    "plan.md",
    "plan.pdf",
    "plan.png",
    "plan.pptx",
  ]);
  const { files: [back] = [] } = await run.convertDocuments({
    files: [`${AT}/plan.docx`],
    format: "md",
  });
  expect(back?.uri).toBe(`${AT}/plan 2.md`);
  expect(await textOf(back?.uri as string)).toMatch(/^# The plan\n\nWe build a [*_]stove[*_]\./);
  expect(await textOf(`${AT}/plan.md`)).toBe(PLAN);
}, 60_000);

test("a chart in a text is written as its table, and never as its call", async () => {
  const { run, read, write, textOf } = await application();
  await write("data/heat.csv", "month,day\nMay,14\nJune,19\n");
  const view = (args: string) =>
    `\`\`\`view\ncommand: org.statewalker.charts/chart\nargs: ${args}\n\`\`\`\n`;
  const text = `# Heat\n\n${view('{ file: data/heat.csv, title: "At the cabin" }')}\n${view('{ file: gone.csv, title: "No file" }')}\nAfter.\n`;
  await write("heat.md", text);
  const files = [`${AT}/heat.md`];
  await run.convertDocuments({ files });
  const [page] = (await seenIn(await read(`${AT}/heat.pdf`))).pages;
  expect(page).toContain("At the cabin month day May 14 June 19 [No file] After.");
  expect(page).not.toContain("command");
  await run.convertDocuments({ files, format: "docx" });
  expect(await textOf(`${AT}/heat.docx`)).toMatch(/\| *June *\| *19 *\|/);
  // Markdown shows the chart itself
  await run.joinDocuments({ files: [...files, `${AT}/plan.md`], format: "md", name: "all" });
  expect(await textOf(`${AT}/all.md`)).toContain("command: org.statewalker.charts/chart");
}, 60_000);

test("rows that are lists are written under the names of their columns", async () => {
  const { command: token } = declare("org.statewalker.document-tools.tests");
  const answering = (id: string, columns?: unknown[]) =>
    command(
      token(id, {
        title: "Costs",
        access: "read",
        embed: "at-once",
        input: {},
        output: s.object({
          columns: s.optional(s.array(s.unknown())),
          rows: s.array(s.array(s.unknown())),
        }),
      }),
      async () => ({ ...(columns ? { columns } : {}), rows: [["May", 14]] }),
    );
  const rows = defineFragment({
    id: "org.statewalker.document-tools.tests",
    contributes: [answering("named", [{ name: "month" }, { name: "cost" }]), answering("unnamed")],
  });
  const { run, write, textOf } = await application({ more: [rows] });
  const block = (id: string) =>
    `\`\`\`view\ncommand: org.statewalker.document-tools.tests/${id}\n\`\`\`\n`;
  await write("costs.md", `# Costs\n\n${block("named")}\n${block("unnamed")}`);
  await run.convertDocuments({ files: [`${AT}/costs.md`], format: "docx" });
  const text = await textOf(`${AT}/costs.docx`);
  expect(text).toMatch(/month\** *\| *\**cost[\s\S]*May *\| *14/);
  expect(text).toContain("[Costs]");
  expect(text).not.toMatch(/\| *0 *\|/);
}, 60_000);

test("several go to a new folder; those that can't be read are left out and named", async () => {
  const { run, write, read, names } = await application();
  await write("bad.docx", "no document");
  await write("list.txt", "Brick 3");
  const files = ["plan.md", "bad.docx", "list.txt"].map((name) => `${AT}/${name}`);
  const made = await run.convertDocuments({ files });
  const folder = `${AT}/Documents, converted`;
  expect(made.folder).toBe(folder);
  expect(made.left).toEqual([{ uri: files[1], why: "not-readable" }]);
  expect(await names(made.folder)).toEqual(["list.pdf", "plan.pdf"]);
  // its picture was found from its own folder
  const plan = await seenIn(await read(`${made.folder}/plan.pdf`));
  expect(plan.pictures).toBe(1);
  expect((await seenIn(await read(`${made.folder}/list.pdf`))).pages[0]).toContain("Brick 3");
  const before = await names();
  await expect(
    run.convertDocuments({ files: [files[1] as string, files[1] as string] }),
  ).rejects.toThrow("bad.docx can't be read");
  expect(await names()).toEqual(before);
}, 60_000);

test("several are joined as chapters, in the order of the list", async () => {
  const { run, write, read, textOf } = await application();
  await write("sub/two.md", "Intro\n\n# A\n\n![p](../plan.png)\n\n# B\n\nlast");
  const files = [`${AT}/sub/two.md`, `${AT}/plan.md`];
  const made = await run.joinDocuments({ files, name: "All.pdf", folder: AT, contents: true });
  expect(made).toEqual({ uri: `${AT}/All.pdf` });
  const seen = await seenIn(await read(`${AT}/All.pdf`));
  expect(seen.outline).toEqual(["two", "  A", "  B", "The plan", "  Steps"]);
  expect(seen.pages[0]).toContain("Contents two 2 A 2 B 2 The plan 3 Steps 3");
  expect([seen.title, seen.pictures]).toEqual(["All", 2]);
  const text = await run.joinDocuments({ files, format: "md", folder: AT });
  expect(await textOf(text.uri as string)).toBe(
    `# two\n\nIntro\n\n## A\n\n![p](${AT}/plan.png)\n\n## B\n\nlast\n\n${PLAN.replaceAll("*", "_")}`,
  );
  const word = await run.joinDocuments({ files, format: "docx", folder: AT });
  const again = await run.convertDocuments({ files: [word.uri as string], format: "pdf" });
  const words = await seenIn(await read(again.files?.[0]?.uri as string));
  expect(words.outline).toEqual(["two", "  A", "  B", "The plan", "  Steps"]);
}, 60_000);

test("what can't be done is refused in words", async () => {
  const { run, write, names } = await application({ withOffice: false });
  const plan = `${AT}/plan.md`;
  await write("empty.md", "");
  const before = await names();
  await expect(run.convertDocuments({ files: [plan], format: "md" })).rejects.toThrow(
    "plan.md is of this format already",
  );
  await expect(run.convertDocuments({ files: [plan], format: "docx" })).rejects.toThrow(
    "makes no files of the type docx",
  );
  await expect(run.joinDocuments({ files: [plan] })).rejects.toThrow("Choose two documents");
  await expect(run.convertDocuments({})).rejects.toThrow("Select documents first");
  await expect(run.convertDocuments({ files: [`${AT}/none.md`] })).rejects.toThrow("No file");
  await write("long.txt", "word ".repeat(200_000));
  await expect(run.convertDocuments({ files: [`${AT}/long.txt`] })).rejects.toThrow("too large");
  expect(await names()).toEqual([...before, "long.txt"].sort());
  await run.convertDocuments({ files: [`${AT}/empty.md`] });
  expect(await names()).toContain("empty.pdf");
}, 60_000);

test("only who may write there makes a file, and is offered it", async () => {
  const { app } = await application();
  const files = [`${AT}/plan.md`];
  await expect(app.runAs("mallory", api.ConvertDocuments, { files })).rejects.toThrow();
  await expect(
    app.runAs("mallory", api.JoinDocuments, { files: [...files, ...files] }),
  ).rejects.toThrow();
  const offered = async (who: string, uris: string[]) =>
    ((await app.runAs(who, FileActionsFor, { uris })) as { actions: { command: string }[] }).actions
      .map(({ command }) => command)
      .filter((id) => id.startsWith(api.ID));
  expect(await offered("alice", files)).toEqual([api.ConvertDocuments.id]);
  expect(await offered("alice", [...files, `${AT}/b.docx`])).toEqual([
    api.ConvertDocuments.id,
    api.JoinDocuments.id,
  ]);
  expect(await offered("alice", [`${AT}/plan.png`])).toEqual([]);
}, 60_000);

test("from the menu the person chooses, and is asked again when it can't be", async () => {
  const { app, run, write, read } = await application({ locale: "de" });
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = (values: Record<string, string | boolean>, choice = "ok") =>
    tab.act(view, "answer", { id: dialog().id, choice, values });
  const file = `${AT}/plan.md`;
  const made = run.convertDocuments({ files: [file], choose: true });
  await tab.until(() => dialog()?.title === "In anderem Format speichern");
  // its own format is not offered
  expect(dialog().inputs[0].options.map((o: Json) => o.value)).toEqual(["pdf", "docx", "pptx"]);
  await answer({ format: "pdf", paper: "letter", contents: true });
  const { files: [its] = [] } = await made;
  const seen = await seenIn(await read(its?.uri as string));
  expect(seen.size).toEqual([612, 792]);
  expect(seen.pages[0]).toContain("Inhalt");

  await write("b.txt", "Second");
  const joined = run.joinDocuments({ files: [file, `${AT}/b.txt`], choose: true });
  await tab.until(() => dialog()?.title === "Dokumente zu einem verbinden");
  const values = { name: "", format: "pdf", paper: "a4", contents: false };
  await answer({ ...values, files: "b.txt" });
  await tab.until(() => dialog()?.problem === "Wählen Sie mindestens zwei Dokumente");
  await answer({ ...values, files: "b.txt\nplan.md" });
  const { uri } = await joined;
  expect(uri).toBe(`${AT}/plan, verbunden.pdf`);
  expect((await seenIn(await read(uri as string))).outline).toEqual(["b", "The plan", "  Steps"]);

  const given = run.convertDocuments({ files: [file], choose: true });
  await tab.until(() => dialog()?.title === "In anderem Format speichern");
  await answer({}, "cancel");
  expect(await given).toEqual({ cancelled: true });
}, 60_000);

test.skipIf(IN_WORKERD)(
  "a host without a Worker Loader says so, and still makes the other types",
  async () => {
    const { run } = await application({ loads: false });
    const files = [`${AT}/plan.md`];
    await expect(run.convertDocuments({ files })).rejects.toThrow(
      "PDFs can't be made where this application runs",
    );
    expect((await run.convertDocuments({ files, format: "docx" })).files).toHaveLength(1);
  },
  60_000,
);
