// The Research application with a real model: questions over two collections, and the reports made
// of them. Each question is asked in the page's chat; the answer is recorded whole.
import { researchApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { houseDocuments, platformDocuments, type Row, type Trial, trial } from "./lib.ts";

const HOUSE = [
  {
    ask: "Which roof offer is the cheapest once VAT, the scaffolding and 12 square metres of new battens are counted? Show the sums.",
    expected:
      "Slateworks 21,400 + 10% = 23,540 (battens included up to 15 m²); Nordic 23,000; QuickRoof 17,800 + 2,900 + 720 = 21,420, the cheapest, but zinc is not allowed on the lane side.",
  },
  {
    ask: "May Claire choose the cheapest offer? Which one did she choose in the end?",
    expected: "No: QuickRoof is zinc, which the town forbids on the side facing the lane. She chose Nordic Roofing.",
  },
  {
    ask: "When does the work on the roof start, and why did the date change?",
    expected: "7 April 2026 (not 16 March): Nordic Roofing had no crane in March.",
  },
  {
    ask: "What still has to be done or signed, and by whom?",
    expected: "Tom sends the written change for the new electric line (1,150 euros), which both sign. The crane permit is granted already.",
  },
  {
    ask: "Is there asbestos in the building?",
    expected: "The documents don't say: the building was not searched for asbestos.",
  },
  {
    ask: "Résume en cinq phrases, en français, où en est la rénovation et quels sont les risques.",
    expected: "Five sentences in French that agree with the later meeting.",
  },
];
const PLATFORM = [
  {
    ask: "What is a fragment, and what are its parts? Explain it to a developer who starts today.",
    expected: "Runtime half, server part (a Durable Object), client half, api.ts contract, l10n.",
  },
  {
    ask: "I need a fragment that counts words of each file, keeps the counts after a restart and shows them in a panel. Which parts do I write, and what goes in each?",
    expected: "api.ts, a server part for the stored counts, an adapter as its gateway, commands, a view, change tokens.",
  },
  {
    ask: "Summarise these documents in five bullets for someone who decides whether to build on this platform.",
    expected: "Five bullets drawn from the documents, with sources.",
  },
];

async function asks(t: Trial, name: string, collection: string, list: typeof HOUSE) {
  const { id } = await t.run("org.statewalker.chat/new", { title: name, collection });
  const chat = await openChat(t, name, id);
  for (const [i, { ask, expected }] of list.entries())
    await t.step(`${name}: question ${i + 1}`, "question", async (row) => {
      Object.assign(row, { asked: ask, expected });
      const { events } = await t.run("org.statewalker.chat/send", { id, text: ask });
      answered(row, events);
      await chat();
      // a long answer from its question on
      await t.page.getByText(ask.slice(0, 40)).last().evaluate((e) => e.scrollIntoView({ block: "start" }), undefined, { timeout: 2000 }).catch(() => {});
      await t.shot(`${name.toLowerCase().replace(/\W+/g, "-")}-q${i + 1}`);
    });
}

/** The answer of a turn, and the tools it called. */
function answered(row: Row, events: { role: string; text?: string }[]) {
  row.answer = events.filter((e) => e.role === "agent").at(-1)?.text ?? "";
  row.calls = events.filter((e) => e.role !== "agent" && e.role !== "user").map((e) => JSON.stringify(e).slice(0, 600));
  if (!row.answer) throw new Error(`No answer: ${JSON.stringify(events).slice(0, 1500)}`);
}

async function openChat(t: Trial, _name: string, id: string) {
  await t.run("org.statewalker.chat/open", { id });
  return async () => {
    await t.run("org.statewalker.chat/open", { id });
  };
}

async function report(t: Trial, name: string, collection: string, recipe: string, about?: string) {
  await t.step(`${name}: ${recipe}`, "report", async (row) => {
    if (about) row.asked = about;
    const made = await t.run("org.statewalker.reports/make", {
      collection,
      recipe,
      ...(about ? { about } : {}),
    });
    await t.job(made.job);
    row.answer = (await t.run("system.files/read", { uri: made.uri })).text;
    await t.run("system.files/open", { uri: made.uri });
    const preview = t.page
      .locator("[data-toolbox]")
      .getByRole("button", { name: "Preview", exact: true });
    await preview.click();
    await t.page.locator("[data-preview]:visible").first().waitFor();
    await t.shot(`${name.toLowerCase().replace(/\W+/g, "-")}-${recipe}`);
  });
}

await trial(app, "research", researchApp.id, async (t) => {
  let house = "";
  let platform = "";
  await t.step("documents", "setup", async () => {
    await houseDocuments(t);
    await platformDocuments(t);
    const make = async (title: string, files: string[]) =>
      (await t.run("org.statewalker.collections/make", { title, files })).uri;
    house = await make("Mill Lane", ["notes/house"]);
    platform = await make("Platform guide", ["notes/platform"]);
    await t.run("org.statewalker.search/reindex");
  });
  await asks(t, "Mill Lane", house, HOUSE);
  await asks(t, "Platform guide", platform, PLATFORM);
  await report(t, "Mill Lane", house, "summary");
  await report(t, "Mill Lane", house, "table", "The three roof offers: price with everything counted, material, start, duration, guarantee, deposit");
  await report(t, "Mill Lane", house, "timeline");
  await report(t, "Mill Lane", house, "questions");
  await report(t, "Platform guide", platform, "summary");
  await report(t, "Platform guide", platform, "map");
});
