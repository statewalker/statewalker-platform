// The wiki's documents beside Markdown and text (statewalker/statewalker-platform#693): a question
// whose answer is only in a Word file, a workbook, a presentation or an e-book is answered from it,
// and the answer cites the heading, the sheet's rows, the slide or the chapter. This host has no
// Worker Loader, so it reads no PDF (org.statewalker.pdf's tests/document.test.ts).

import { localHost } from "@statewalker/core.host.node";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { FirstQuestions } from "@statewalker/fragment.assistant/api";
import { Ask, ListWikis, SearchWiki } from "@statewalker/fragment.wiki/api";
import { WriteFile } from "@statewalker/system.files/api";
import { strToU8, zipSync } from "fflate";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "alice/chat";
const GUIDE = "resource://notes/guide";

const zip = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])));
const rels = (id: string, target: string) =>
  `<Relationships><Relationship Id="${id}" Target="${target}"/></Relationships>`;

const paragraph = (text: string, level?: number) =>
  `<w:p><w:pPr>${level === undefined ? "" : `<w:outlineLvl w:val="${level}"/>`}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
const docx = (...body: string[]) =>
  zip({ "word/document.xml": `<w:document><w:body>${body.join("")}</w:body></w:document>` });
const xlsx = (sheet: string, rows: string[][]) =>
  zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="${sheet}" r:id="r1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels("r1", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${rows
      .map(
        (cells, r) =>
          `<row r="${r + 1}">${cells
            .map(
              (text, c) => `<c r="${"ABC"[c]}${r + 1}" t="inlineStr"><is><t>${text}</t></is></c>`,
            )
            .join("")}</row>`,
      )
      .join("")}</sheetData></worksheet>`,
  });
const pptx = (...slides: string[]) =>
  zip({
    "ppt/presentation.xml": `<p:presentation><p:sldIdLst>${slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="s${i + 1}"/>`)
      .join("")}</p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": `<Relationships>${slides
      .map((_, i) => `<Relationship Id="s${i + 1}" Target="slides/slide${i + 1}.xml"/>`)
      .join("")}</Relationships>`,
    ...Object.fromEntries(
      slides.map((text, i) => [
        `ppt/slides/slide${i + 1}.xml`,
        `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
      ]),
    ),
  });

async function wiki() {
  const h = localHost(catalog, { debug: true });
  const [alice, bob] = [await h.login("alice"), await h.login("bob")];
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json.value ?? json;
  };
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", command.id, args);
  await call(alice, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.chat",
  });
  const write = (path: string, bytes: Uint8Array) =>
    run(alice, WriteFile, {
      uri: `${GUIDE}/${path}`,
      base64: Buffer.from(bytes).toString("base64"),
    });
  await write(
    "offer.docx",
    docx(
      paragraph("Scope", 0),
      paragraph("Walls."),
      paragraph("Warranty", 0),
      paragraph("The warranty lasts seven years."),
    ),
  );
  await write(
    "Budget [v2].xlsx",
    xlsx("Costs", [
      ["Item", "Price"],
      ["Scaffolding", "4200 euros"],
    ]),
  );
  await write(
    "sea.epub",
    zip({
      "META-INF/container.xml": `<container><rootfile full-path="book.opf"/></container>`,
      "book.opf": `<package><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`,
      "a.xhtml":
        "<html><body><h1>Sails</h1><p>Canvas.</p><h1>Anchors</h1><p>The anchor weighs ninety stones.</p></body></html>",
    }),
  );
  await write("kickoff.pptx", pptx("Welcome", "The mascot is an otter"));
  return { alice, bob, call, run, write };
}

test("an answer found only in a Word file, a workbook or a slide cites its place", async () => {
  const { alice, run, write } = await wiki();
  const ask = (question: string) => run(alice, Ask, { question });
  const cited = async (question: string) => {
    const answer = await ask(question);
    // the words of the question rank its document first
    expect(answer.text).toContain(answer.citations[0].cite);
    return { text: answer.text, ...answer.citations[0] };
  };

  const word = await cited("How long is the warranty?");
  expect(word).toMatchObject({
    uri: `${GUIDE}/offer.docx`,
    section: "warranty",
    title: "Warranty",
    cite: "[[/offer.docx#warranty]]",
  });
  expect(word.text).toContain("seven years");
  // a Word file has no place but its headings
  expect(word).not.toHaveProperty("startLine");

  // the brackets of its name do not break the citation
  const sheet = await cited("What does the scaffolding cost?");
  expect(sheet).toMatchObject({ uri: `${GUIDE}/Budget [v2].xlsx`, sheet: "Costs", startRow: 1 });
  expect(sheet.text).toContain("4200 euros");

  const slide = await cited("Which animal is the mascot?");
  expect(slide).toMatchObject({ uri: `${GUIDE}/kickoff.pptx`, slide: 2 });
  expect(slide.text).toContain("otter");

  const chapter = await cited("How much does the anchor weigh?");
  expect(chapter).toMatchObject({ uri: `${GUIDE}/sea.epub`, title: "Anchors" });
  expect(chapter.text).toContain("ninety stones");

  expect((await run(alice, ListWikis)).wikis[0]).toMatchObject({ documents: 4 });
  // a new chat's questions count them, since they can be answered
  await write("2026-Q3.xlsx", xlsx("Figures", [["Revenue"]]));
  expect((await run(alice, FirstQuestions)).questions).toContain("Summarise the Q3 2026 figures");
}, 60_000);

test("a changed document is indexed again, and one hidden from a member answers them nothing", async () => {
  const { alice, bob, call, run, write } = await wiki();
  const uris = async (token: string, query: string) =>
    (await run(token, SearchWiki, { query })).results.map((r: Json) => r.uri);
  expect(await uris(alice, "warranty")).toEqual([`${GUIDE}/offer.docx`]);

  await call(alice, "share", "bob", "viewer");
  await call(alice, "setRules", [{ path: `${GUIDE}/offer.docx`, mode: "hidden", role: "viewer" }]);
  expect(await uris(bob, "warranty")).toEqual([]);
  const his = await run(bob, Ask, { question: "How long is the warranty?" });
  expect(JSON.stringify(his)).not.toMatch(/offer|seven years/);
  expect(await uris(bob, "otter")).toEqual([`${GUIDE}/kickoff.pptx`]);

  await write("offer.docx", docx(paragraph("Guarantee", 0), paragraph("Ten years.")));
  expect(await uris(alice, "warranty")).toEqual([]);
  expect(await uris(alice, "guarantee")).toEqual([`${GUIDE}/offer.docx`]);
}, 60_000);

test("a protected document is counted for its readers only, an agent included", async () => {
  const { alice, bob, call, run, write } = await wiki();
  // what Word saves with a password: a container of another kind
  const compound = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0];
  await write("private/locked.docx", new Uint8Array(compound));
  await call(alice, "share", "bob", "viewer");
  await call(alice, "setRules", [{ path: `${GUIDE}/private`, mode: "hidden", role: "viewer" }]);
  const agent = asAgent(alice, "assistant");
  for (const [token, unread] of [
    [alice, 1],
    [agent, 1],
    [bob, undefined],
  ] as const) {
    const answer = await run(token, Ask, { question: "How long is the warranty?" });
    expect(answer.citations[0].path).toBe("offer.docx");
    expect(answer.unread).toBe(unread);
    expect((await run(token, ListWikis)).wikis[0].unread).toBe(unread ?? 0);
  }
}, 60_000);
