// The kitchen sink's page in a browser: what a new workspace opens on, and the sample files in
// their viewers. `pageChecks` clicks through them; `SHOTS` are the screenshots of its README.

import { existsSync, readFileSync } from "node:fs";
import type { HostPage, PageShot } from "@statewalker/devkit.app.node/hosts";
import type { Page } from "playwright-core";

// biome-ignore lint/suspicious/noExplicitAny: the page's window, and answers of any JSON
type Json = any;

const NOTES = "resource://notes";

/** Runs commands of the page's runtime, as the page's user. */
export const runIn =
  (page: Page, runtime: string) =>
  (id: string, args: object = {}): Promise<Json> =>
    page.evaluate(([rt, id, args]) => (window as Json).pm.call("runtime", rt, "run", id, args), [
      runtime,
      id,
      args,
    ] as const);

const tab = (page: Page, title: string) => page.locator(".dv-tab", { hasText: title }).first();

/** Shows a view by its icon in the page's bar. */
const show = (page: Page, title: RegExp) =>
  page
    .locator("[data-rail]")
    .and(page.getByRole("button", { name: title }))
    .click();

/** Goes to one of the application's places, by its button. */
const goTo = (page: Page, title: string) =>
  page.locator("[data-app-place]", { hasText: title }).click();

/** The samples are written, the page of welcome is open with its chart, and the app of `web` runs in
 * the preview, which the place where things are built shows beside it where there is room (`beside`);
 * then the files again. */
export async function welcomed(page: Page, beside = true) {
  await page.getByRole("heading", { name: "Kitchen sink" }).first().waitFor({ timeout: 60_000 });
  if (!beside) return;
  await goTo(page, "Build");
  await show(page, /^Preview/);
  await page
    .frameLocator('iframe[title="web"]')
    .getByRole("heading", { name: "Hello, Alice!" })
    .waitFor({ timeout: 60_000 });
  await goTo(page, "Files");
}

/** What is shown to compare the styles: the page of welcome with its chart. */
export const inStyle = (page: Page) =>
  page.getByRole("heading", { name: "Kitchen sink" }).first().waitFor({ timeout: 60_000 });

/** Opens the budget's tabs as tables and writes a query, its names completed. */
async function askInSql(page: Page, run: ReturnType<typeof runIn>) {
  await run("org.statewalker.sql-tables/open", { file: `${NOTES}/documents/budget.xlsx` });
  const answer = page.getByRole("table", { name: "Rows" });
  await answer.getByText("Terrace").waitFor();
  await page.locator(".cm-content[aria-label=SQL]").click();
  await page.keyboard.press("ControlOrMeta+A");
  // on one line: Enter would take what the list offers just then
  await page.keyboard.type('select Item, "Left" from Budget where "Left" > 1000 order by Plann');
  await page.locator(".cm-tooltip-autocomplete").getByText("Planned").waitFor();
  // the list takes keys a moment after it is shown
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Enter");
  await answer.getByText("Planned").waitFor({ state: "detached" });
  await answer.getByText("Kitchen").waitFor();
}

/** A file of several queries: all of them by Run, then the one at the cursor. */
async function severalQueries(page: Page, run: ReturnType<typeof runIn>) {
  const uri = `${NOTES}/documents/questions.sql`;
  const text = [
    "-- what each work costs",
    'select Item, Planned, Spent from Budget where "Left" > 1000;',
    "",
    "/* the largest of them; its name too */",
    "select Item, Planned",
    "from Budget where Item <> 'Total'",
    "order by Planned desc limit 1;",
    "",
    "select count(*) as works from Budget where Item <> 'Total';",
  ].join("\n");
  await run("system.files/write", { uri, text });
  await run("org.statewalker.sql-tables/open", { file: uri });
  // the first one is asked as the file opens
  await page.getByRole("table", { name: "Rows" }).getByText("Spent").waitFor();
  await page.getByRole("button", { name: "Run All", exact: true }).click();
  await page.getByRole("tab", { name: /select count/ }).click();
  await page.getByRole("columnheader", { name: "works" }).waitFor();
  await page.locator(".cm-content[aria-label=SQL]").getByText("order by").click();
  await page.locator(".cm-sql-aim").nth(2).waitFor();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("tab", { name: /select count/ }).waitFor({ state: "detached" });
  await page.getByRole("status").getByText("Rows: 1 ·").waitFor();
}

/** The temperatures and the budget in one database: a query as a chart, its rows saved. */
async function askSeveral(page: Page, run: ReturnType<typeof runIn>) {
  await run("org.statewalker.sql-tables/make", {
    files: [`${NOTES}/data/temperatures.csv`, `${NOTES}/documents/budget.xlsx`],
    name: "cabin",
    open: true,
  });
  await page.getByRole("button", { name: "More for Budget" }).waitFor();
  await page.getByRole("table", { name: "Rows" }).getByText("Jan").waitFor();
  await page.getByRole("button", { name: "Chart", exact: true }).click();
  await page.locator("[data-chart] svg").first().waitFor();
  await page.getByRole("button", { name: "Save As…" }).click();
  await page.getByLabel("File Name").fill("days.csv");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "days.csv" }).waitFor();
  const { text } = await run("system.files/read", { uri: `${NOTES}/data/days.csv` });
  if (!text.startsWith("month,day,night\nJan,")) throw new Error(`Saved: ${text}`);
}

/** The budget as a page made of queries: another work is chosen, and its numbers follow. */
async function pageOfQueries(page: Page, run: ReturnType<typeof runIn>) {
  await run("org.statewalker.sql-pages/open", { file: `${NOTES}/documents/budget.sql` });
  await page.getByText("33,000", { exact: true }).waitFor();
  await page.getByLabel("Work", { exact: true }).selectOption("Kitchen");
  await page.getByText("7,800", { exact: true }).first().waitFor();
  await page.getByText("33,000", { exact: true }).waitFor({ state: "detached" });
}

/** The supplies as a page: a search, a row added by its form, and the page shows it by itself. */
async function pageWithForms(page: Page, run: ReturnType<typeof runIn>) {
  await run("org.statewalker.build/build", { project: "tools" });
  await run("org.statewalker.sql-pages/open", { file: `${NOTES}/tools/supplies.sql` });
  await page.getByText("Page 1 of 3").waitFor({ timeout: 60_000 });
  await page.getByRole("searchbox", { name: "Search", exact: true }).fill("nails");
  await page.getByText("Page 1 of 1").waitFor();
  const form = page.getByRole("form", { name: "Something is missing" });
  await form.getByLabel("What").fill("Brass nails");
  await form.getByLabel("How many").fill("30");
  await form.getByRole("button", { name: "Add" }).click();
  await page.getByRole("cell", { name: "Brass nails" }).waitFor({ timeout: 30_000 });
  // what the action said stays beside the changed rows
  await form.getByText("Brass nails: added.").waitFor();
}

/** Draws a box over the head of the stove's manual and blacks it out, with a word of its text. */
async function blackOut(page: Page, run: ReturnType<typeof runIn>) {
  await run("system.files/open", { uri: `${NOTES}/documents/stove-manual.pdf` });
  await page.getByRole("button", { name: "Mark areas" }).click();
  const box = await page.locator("[data-page='1'] [data-marking]").boundingBox();
  if (!box) throw new Error("The manual's first page is not shown");
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.03);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.1, { steps: 4 });
  await page.mouse.up();
}
/** Signs the sweep's order by hand, over its line. */
async function signByHand(page: Page, run: ReturnType<typeof runIn>) {
  await run("system.files/open", { uri: `${NOTES}/documents/sweep-order.pdf` });
  await page.getByRole("button", { name: "Sign by hand" }).click();
  const sheet = page.locator("[data-page='1'] [data-drawing]");
  // its line is below the edge of a small window
  await sheet.hover();
  await page.mouse.wheel(0, 250);
  await page.waitForTimeout(300);
  const box = await sheet.boundingBox();
  if (!box) throw new Error("The order is not shown");
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(0.58, 0.69));
  await page.mouse.down();
  for (let i = 1; i <= 40; i++)
    await page.mouse.move(...at(0.58 + i * 0.006, 0.685 - 0.018 * Math.sin(i / 2.2)));
  await page.mouse.up();
}
async function signed(page: Page, run: ReturnType<typeof runIn>) {
  await signByHand(page, run);
  await page.getByRole("button", { name: "Place a Signature…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("not a digital signature").waitFor();
  await dialog.getByRole("button", { name: "Place It" }).click();
  await page.getByText("sweep-order, signed.pdf is made").first().waitFor();
  await run("system.files/open", { uri: `${NOTES}/documents/sweep-order, signed.pdf` });
  await tab(page, "sweep-order, signed.pdf").waitFor();
}
/** Draws a box on the picture of the cabin. */
async function markPicture(page: Page, run: ReturnType<typeof runIn>) {
  await run("system.files/open", { uri: `${NOTES}/documents/cabin.png` });
  const view = page
    .locator("[data-panel]")
    .filter({ has: page.getByAltText("cabin.png") })
    .last();
  await view.getByRole("button", { name: "Mark areas" }).click();
  const box = await view.locator("[data-marking]").boundingBox();
  if (!box) throw new Error("The picture is not shown");
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 4 });
  await page.mouse.up();
}
async function hidden(page: Page, run: ReturnType<typeof runIn>) {
  await markPicture(page, run);
  await page.getByRole("button", { name: "Hide… (1)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hide Them" }).click();
  await page.getByText("cabin, covered.png is made").first().waitFor();
}
async function blackedOut(page: Page, run: ReturnType<typeof runIn>) {
  await blackOut(page, run);
  await page.getByRole("button", { name: "Black Out… (1)" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^Words to take out/).fill("wood");
  await dialog.getByRole("button", { name: "Black Out", exact: true }).click();
  await page.getByText("stove-manual, blacked out.pdf is made").first().waitFor();
  await run("system.files/open", { uri: `${NOTES}/documents/stove-manual, blacked out.pdf` });
  await tab(page, "stove-manual, blacked out.pdf").waitFor();
}

/** A chat moved to the side stays in the place it was opened in, one in the centre is in every place:
 * also when the page is loaded again. */
async function chatAtTheSide(page: Page, run: ReturnType<typeof runIn>) {
  const errors: string[] = [];
  const add = (e: Error) => errors.push(e.message);
  page.on("pageerror", add);
  await goTo(page, "Ask");
  const open = async () => {
    const { surfaceId } = await run("org.statewalker.chat/new");
    const tab = page.locator(`[data-tab][data-panel-id="${surfaceId}"]`);
    await tab.waitFor();
    return tab;
  };
  const centre = await open();
  const chat = await open();
  await chat.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to the right" }).click();
  await goTo(page, "Files");
  await chat.waitFor({ state: "detached" });
  await page.reload();
  await centre.waitFor();
  await goTo(page, "Ask");
  await chat.waitFor();
  page.off("pageerror", add);
  if (errors.length) throw new Error(`The page failed: ${errors[0]}`);
}

export async function pageChecks({ page, open }: HostPage) {
  const runtime = "alice/welcome";
  const run = runIn(page, runtime);
  console.log("\nThe page of a new workspace");
  await open(`runtime=${runtime}`);
  await welcomed(page);
  await page.getByText("At the cabin, °C").first().waitFor();
  console.log("   its samples, a chart in a text, and an app built and running beside it");

  for (const [path, words] of [
    ["documents/roof-offer.docx", "Offer for the roof"],
    ["documents/plan.pptx", "cabin"],
    ["cabin/diary.md", "The roofer came."],
  ] as const) {
    await run("system.files/open", { uri: `${NOTES}/${path}` });
    await tab(page, path.split("/").pop() as string).waitFor();
    await page.getByText(words, { exact: false }).locator("visible=true").first().waitFor();
  }
  // drawn on a canvas
  for (const path of ["documents/budget.xlsx", "documents/stove-manual.pdf"]) {
    await run("system.files/open", { uri: `${NOTES}/${path}` });
    await page.locator("canvas:visible, img[src^=blob]:visible").first().waitFor();
  }
  console.log("   Word, PowerPoint, Markdown, Excel and PDF, each in its viewer");
  await blackedOut(page, run);
  console.log("   a part of a PDF marked in its viewer, and blacked out with a word of its text");
  await signed(page, run);
  console.log("   a form signed by hand in its viewer");
  await hidden(page, run);
  console.log("   a part of a picture marked in its viewer, and hidden");
  await joined(page, run);
  console.log("   three documents joined into one PDF, in the dialog");
  if (HEARS) {
    await transcribed(page, run);
    console.log("   a recording transcribed, and its text open");
    await played(page, run);
    console.log("   the recording played from a phrase, which is marked");
  }
  await askInSql(page, run);
  console.log("   the budget asked in SQL, in the page");
  await severalQueries(page, run);
  console.log("   several queries of one file: all of them, then the one at the cursor");
  await askSeveral(page, run);
  console.log("   two files in one SQL database: a chart, and the rows saved as a file");
  await pageOfQueries(page, run);
  console.log("   a page made of queries, its numbers after what is chosen");
  await pageWithForms(page, run);
  console.log("   a page with a search and a form, which shows the row that it added");
  await chatAtTheSide(page, run);
  console.log("   a chat at the side, which stays in its place, and the page loaded again");
}

/** The plan of the cabin: its walls, its rooms and its stove. */
const PLAN = `${NOTES}/cabin/plan.drawing`;
async function planned(run: ReturnType<typeof runIn>): Promise<void> {
  const ink = "#1f2933";
  const room = (id: string, x: number, y: number, w: number, h: number, fill: string) => ({
    do: "create",
    id,
    kind: "rectangle",
    x,
    y,
    style: { fill, stroke: ink, width: 6 },
    props: { w, h },
  });
  const word = (text: string, x: number, y: number, size = 22, w = 200) => ({
    do: "create",
    kind: "text",
    x,
    y,
    style: { fill: ink },
    props: { text, size, w },
  });
  await run("org.statewalker.drawing/new", {
    file: PLAN,
    steps: [
      room("living", 0, 0, 480, 380, "#fff3df"),
      room("bedroom", 480, 0, 300, 220, "#e3eefc"),
      room("bath", 480, 220, 300, 160, "#e0f5ec"),
      word("Living room", 28, 26),
      word("Bedroom", 508, 26),
      word("Bath", 508, 246),
      room("table", 90, 200, 150, 90, "#e8c9a0"),
      {
        ...room("stove", 350, 60, 84, 84, "#ff8a5c"),
        style: { fill: "#ff8a5c", stroke: ink, width: 3 },
      },
      word("The stove", 190, 92, 18, 90),
      {
        do: "create",
        kind: "arrow",
        style: { stroke: ink, width: 2.5 },
        props: { from: { x: 282, y: 104 }, to: { node: "stove" } },
      },
    ],
  });
}

/** The plan in its editor, the stove selected by a click. */
async function drawPlan(page: Page, run: ReturnType<typeof runIn>): Promise<void> {
  await planned(run);
  await run("system.files/open", { uri: PLAN });
  const drawing = page.getByRole("application");
  await drawing.waitFor();
  await page.waitForTimeout(2500); // its tiles, and the fade of its words
  const at = await drawing.boundingBox();
  if (!at) throw new Error("the drawing has no place");
  // the drawing is fitted in, its middle in the middle
  const zoom = Math.min((at.width - 80) / 786, (at.height - 80) / 386, 1);
  await page.mouse.click(
    at.x + at.width / 2 + (392 - 390) * zoom,
    at.y + at.height / 2 + (102 - 190) * zoom,
  );
  await page.locator("[data-selected]").waitFor();
}

/** A village on a river: some thousand plots and trees, as a file of a map has them. */
async function mapOfVillage(page: Page, run: ReturnType<typeof runIn>): Promise<void> {
  let seed = 7;
  const any = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const at = (x: number, y: number) => [6.86 + x / 77_000, 45.92 - y / 111_320];
  const feature = (type: string, coordinates: unknown, properties: object) =>
    JSON.stringify({ type: "Feature", properties, geometry: { type, coordinates } });
  const area = (points: number[][], properties: object) => {
    const ring = points.map(([x = 0, y = 0]) => at(x, y));
    return feature("Polygon", [[...ring, ring[0]]], properties);
  };
  const river = (x: number) => 620 + 130 * Math.sin(x / 260) + x / 8;
  const along = Array.from({ length: 81 }, (_, i) => i * 20);
  const features = [
    area(
      [
        ...along.map((x) => [x, river(x) - 34]),
        ...[...along].reverse().map((x) => [x, river(x) + 34]),
      ],
      { name: "The river", fill: "#a9d3ee", stroke: "#6fa9cf" },
    ),
  ];
  const roofs = ["#e9c6a5", "#dba98c", "#f0dcc0", "#cfc3b4"];
  for (let x = 20; x < 1580; x += 26)
    for (let y = 20; y < 1180; y += 22) {
      const street = x % 208 < 30 || y % 154 < 24;
      const wet = Math.abs(y - river(x)) < 62;
      if (street || wet) continue;
      if (any() < 0.12) {
        features.push(feature("Point", at(x + 9, y + 8), { "marker-color": "#6f9f5e" }));
        continue;
      }
      const [w, h] = [12 + any() * 10, 9 + any() * 9];
      const fill = roofs[Math.floor(any() * roofs.length)];
      const corners = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
      features.push(area(corners, { fill, stroke: "#8d7560" }));
    }
  const uri = `${NOTES}/cabin/village.geojson`;
  const text = `{"type":"FeatureCollection","features":[\n${features.join(",\n")}\n]}\n`;
  await run("system.files/write", { uri, text });
  // a round square is cut out of the houses there
  await run("org.statewalker.drawing/edit", {
    file: uri,
    steps: [
      { do: "create", id: "square", kind: "ellipse", x: 690, y: 250, props: { w: 190, h: 190 } },
      { do: "cut", by: "square" },
    ],
  });
  await run("system.files/open", { uri });
  const map = page.getByRole("application");
  await map.waitFor();
  await page.waitForTimeout(2500); // its tiles
  const place = await map.boundingBox();
  if (!place) throw new Error("the map has no place");
  // what is in the middle: the river
  type Box = { x: number; y: number; w: number; h: number };
  const { box } = (await run("org.statewalker.drawing/read", { file: uri, rows: 1 })) as {
    box: Box;
  };
  const [x, y] = [box.x + box.w / 2, box.y + box.h / 2];
  const { objects } = (await run("org.statewalker.drawing/read", {
    file: uri,
    box: { x, y: y - 40, w: 60, h: 30 },
  })) as { objects: { object: { kind: string }; box: Box }[] };
  const middle = objects.find(({ object }) => object.kind === "path")?.box;
  if (!middle) throw new Error("nothing in the middle");
  const zoom = Math.min((place.width - 80) / box.w, (place.height - 80) / box.h, 1);
  await page.mouse.click(
    place.x + place.width / 2 + (middle.x + middle.w / 2 - x) * zoom,
    place.y + place.height / 2 + (middle.y + middle.h / 2 - y) * zoom,
  );
  await page.locator("[data-selected]").waitFor();
}

/** The cabin with walls and doors, drawn and as a model. */
async function houseIn3d(page: Page, run: ReturnType<typeof runIn>): Promise<void> {
  const file = `${NOTES}/cabin/house.drawing`;
  const wall = (x: number, y: number, dx: number, dy: number) => ({
    ...{ do: "create", kind: "wall", x, y },
    props: { from: { x: 0, y: 0 }, to: { x: dx, y: dy } },
  });
  const door = (x: number, y: number) => ({ do: "create", kind: "door", x, y });
  await run("org.statewalker.drawing/new", {
    file,
    steps: [
      wall(0, 0, 780, 0),
      wall(780, 0, 0, 460),
      wall(780, 460, -780, 0),
      wall(0, 460, 0, -460),
      wall(470, 0, 0, 460),
      wall(470, 250, 310, 0),
      door(200, 460),
      door(470, 130),
      door(470, 350),
    ],
  });
  await run("org.statewalker.floor-plan/show", { file });
  await page.locator("canvas").first().waitFor();
}

const SIGN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" width="400" height="240">
  <!-- for the gate -->
  <rect x="20" y="20" width="360" height="200" rx="16" fill="#fff3df" stroke="#8b5a2b" stroke-width="2"/>
  <g id="house" transform="translate(60 60)">
    <polygon points="0,50 60,0 120,50" fill="#b0413e"/>
    <rect x="12" y="50" width="96" height="70" fill="#e8c9a0"/>
    <path d="M50 120V85a10 10 0 0 1 20 0v35z" fill="#5b3a1e"/>
  </g>
  <circle cx="320" cy="70" r="24" fill="#f5c542"/>
  <text x="290" y="160" font-size="28" font-family="Arial" text-anchor="middle" fill="#5b3a1e">The Cabin</text>
  <text x="290" y="190" font-size="14" font-family="Arial" text-anchor="middle">open all year</text>
</svg>
`;
/** An SVG picture in the same editor, its house selected. */
async function signInSvg(page: Page, run: ReturnType<typeof runIn>): Promise<void> {
  const uri = `${NOTES}/cabin/sign.svg`;
  await run("system.files/write", { uri, text: SIGN });
  await run("system.files/open", { uri });
  const drawing = page.getByRole("application");
  await drawing.waitFor();
  await page.waitForTimeout(2500); // its tiles, and the fade of its words
  const at = await drawing.boundingBox();
  if (!at) throw new Error("the drawing has no place");
  await page.mouse.click(at.x + at.width / 2 - 90, at.y + at.height / 2 + 40);
  await page.locator("[data-selected]").waitFor();
}

/** The plan in a note, a ring written around its stove with the pen. */
async function planInNote(page: Page, run: ReturnType<typeof runIn>): Promise<void> {
  await planned(run);
  const uri = `${NOTES}/cabin/stove.md`;
  const text =
    "# Where the stove goes\n\nNear the wall to the bedroom, which it warms too:\n\n" +
    "![The plan of the cabin](plan.drawing)\n\nThe chimney goes straight up from there.\n";
  await run("system.files/write", { uri, text });
  await run("system.files/open", { uri });
  await page.locator("[data-drawing] svg").waitFor();
  await page.locator("[data-drawing]").click();
  const drawing = page.getByRole("application");
  await drawing.waitFor();
  await page.waitForTimeout(2500); // its tiles, and the fade of its words
  const at = await drawing.boundingBox();
  if (!at) throw new Error("the drawing has no place");
  const zoom = Math.min((at.width - 80) / 786, (at.height - 80) / 386, 1);
  await page.keyboard.press("n");
  const ring = (turn: number) =>
    page.mouse.move(
      at.x + at.width / 2 + (392 - 390 + 76 * Math.cos(turn)) * zoom,
      at.y + at.height / 2 + (102 - 190 + 66 * Math.sin(turn)) * zoom,
    );
  await ring(0);
  await page.mouse.down();
  for (let turn = 0.2; turn < 6.7; turn += 0.2) await ring(turn);
  await page.mouse.up();
}

const shot = (name: string, act: (page: Page, run: ReturnType<typeof runIn>) => Promise<void>) => ({
  name,
  viewport: { width: 1440, height: 900 },
  query: `runtime=alice/${name}`,
  act: async (page: Page) => {
    await welcomed(page);
    await act(page, runIn(page, `alice/${name}`));
    await page.waitForTimeout(2500);
  },
});

/** The dialog that joins three documents, opened as the explorer's menu does. */
async function joining(page: Page, run: ReturnType<typeof runIn>) {
  const files = ["welcome.md", "documents/budget.xlsx", "documents/plan.pptx"].map(
    (name) => `${NOTES}/${name}`,
  );
  // it answers once the dialog is
  void run("org.statewalker.document-tools/join", { files, choose: true }).catch(() => {});
  await page.getByRole("dialog").getByText("Join Documents into One").waitFor();
}
async function joined(page: Page, run: ReturnType<typeof runIn>) {
  await joining(page, run);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name of the new document").fill("The roof");
  await dialog.getByRole("button", { name: "Join", exact: true }).click();
  // in the explorer: only what is started in the page itself is told of by a message
  await page.getByText("The roof.pdf", { exact: true }).first().waitFor({ timeout: 60_000 });
}

/** The recording that is transcribed, played from its first phrase: a click on it. */
async function played(page: Page, run: ReturnType<typeof runIn>) {
  await run("system.files/open", { uri: `${NOTES}/documents/speech.mp3` });
  const phrase = page.getByRole("button", { name: /ask not what your country/i }).first();
  await phrase.click({ timeout: 30_000 });
  await page.locator("[aria-current=true]", { hasText: /ask not/i }).waitFor();
  const video = page.frameLocator('iframe[title="Player"]').locator("video");
  await video.evaluate(
    (its: HTMLVideoElement) =>
      new Promise<void>((done) => {
        if (its.currentTime > 0.5) done();
        its.addEventListener("timeupdate", () => its.currentTime > 0.5 && done());
      }),
  );
  await video.evaluate((its: HTMLVideoElement) => its.pause());
}

/** Whether the speech model is shipped (`pnpm speech`). */
const HEARS = existsSync(
  new URL("../shipped/org.statewalker.transcripts/manifest.json", import.meta.url),
);
/** A recording transcribed as the explorer's menu does, by the dialog, and its text opened. */
async function transcribed(page: Page, run: ReturnType<typeof runIn>) {
  const file = `${NOTES}/documents/speech.mp3`;
  const sound = "../../../fragments/org.statewalker.transcripts/tests/fixtures/speech.mp3";
  const base64 = readFileSync(new URL(sound, import.meta.url)).toString("base64");
  await run("system.files/write", { uri: file, base64 });
  // it answers once the dialog is
  void run("org.statewalker.transcripts/transcribe", { file, choose: true }).catch(() => {});
  const dialog = page.getByRole("dialog");
  // it is found out when nothing is chosen
  await dialog.getByLabel("Language spoken").getByText("Find it out").waitFor();
  await dialog.getByLabel("Language spoken").click();
  // the list takes keys once one of its languages has the focus
  const focused = page.locator('[role="option"]:focus');
  await focused.waitFor();
  // a hundred languages: the first letters find one
  await page.keyboard.type("engl");
  await focused.filter({ hasText: "English" }).waitFor();
  await page.keyboard.press("Enter");
  await dialog.getByLabel("Language spoken").getByText("English").waitFor();
  await dialog.getByLabel("Name of the new file").fill("Inaugural address");
  await dialog.getByRole("button", { name: "Transcribe", exact: true }).click();
  await page.getByText("speech.mp3 is transcribed").first().waitFor({ timeout: 90_000 });
  await run("system.files/open", { uri: `${NOTES}/documents/Inaugural address.md` });
  await page
    .getByText(/ask not what your country/i)
    .first()
    .waitFor();
}

export const SHOTS: PageShot[] = [
  // a new workspace: what the samples are, with a chart; the app built and running beside it
  shot("1-start", async () => {}),
  // an offer in Word, changed, beside its version from before
  shot("2-versions", async (_page, run) => {
    const uri = `${NOTES}/documents/roof-offer.docx`;
    await run("org.statewalker.doc-versions/save", { uri });
    await run("system.files/edit-document", {
      uri,
      edits: [
        { do: "replace", old: "30 April", new: "15 May" },
        { do: "replace", old: "20 cm of wood fibre", new: "24 cm of wood fibre" },
      ],
    });
    await run("org.statewalker.doc-versions/save", { uri });
    const { versions } = await run("org.statewalker.doc-versions/versions", { uri });
    await run("org.statewalker.doc-versions/beside", { uri, from: versions.at(-1).id });
  }),
  // a project under git: what changed since the commit, in the files and in the editor
  shot("3-project", async (page, run) => {
    const project = `${NOTES}/web`;
    await run("org.statewalker.git/init", { project });
    await run("org.statewalker.git/commit", { project, message: "The web app" });
    const uri = `${project}/src/greet.ts`;
    const { text } = await run("system.files/read", { uri });
    await run("system.files/write", { uri, text: `// How people are met.\n${text}` });
    await run("system.files/open", { uri });
    await run("system.explorer/reveal", { uri });
    await page.locator(".cm-change").first().waitFor();
  }),
  // the tabs of an Excel file as tables, asked in SQL
  shot("4-sql", askInSql),
  // several queries in one file, all of them run
  shot("10-sql-queries", async (page, run) => {
    await severalQueries(page, run);
    await page.locator(".cm-content[aria-label=SQL]").blur();
    await page.getByRole("button", { name: "Run All", exact: true }).click();
    await page.getByRole("tablist", { name: "Answers" }).getByRole("tab").nth(1).click();
    await page.locator(".cm-content[aria-label=SQL]").getByText("order by").click();
  }),
  // two files in one database, a query of it as a chart
  shot("5-database", askSeveral),
  // the budget as a page made of queries
  shot("6-sql-page", async (page, run) => {
    await pageOfQueries(page, run);
    await page.getByLabel("Work", { exact: true }).selectOption("All");
    await page.getByText("33,000", { exact: true }).waitFor();
  }),
  // a page with a search, and forms that change what scripts keep
  shot("8-sql-form", pageWithForms),
  // a box drawn on a PDF, before it is blacked out
  shot("9-black-out", blackOut),
  // a form signed by hand, before the copy is made
  shot("9-sign", signByHand),
  // a box drawn on a picture, before it is hidden
  shot("9-hide", markPicture),
  // documents of three types about to become one
  shot("9-join", joining),
  // what is said in a recording, where the speech model is shipped
  ...(HEARS ? [shot("9-transcribe", transcribed)] : []),
  // the plan of the cabin as a drawing, its stove selected
  shot("10-drawing", drawPlan),
  // the same plan worked in inside a note
  shot("11-drawing-in-a-note", planInNote),
  shot("12-map-of-a-village", mapOfVillage),
  // walls and doors, which another fragment adds to drawings, as a model
  shot("13-house-in-3d", houseIn3d),
  // an SVG picture in the editor of drawings
  shot("14-svg", signInSvg),
  // a notebook whose cells ask the project's tables, beside its page in the site: one cell as the page
  // runs, one answered when the site was built. The build fetches the site's packages
  shot("7-notebook", async (page, run) => {
    await run("org.statewalker.build/build", { project: "lab" });
    await run("system.files/open", { uri: `${NOTES}/lab/seasons.md` });
    await run("org.statewalker.preview/show", { project: "lab" });
    const preview = page.locator('[data-panel^="preview-"]');
    const address = preview.getByLabel("Address in the site");
    await address.fill("/seasons.html");
    await address.press("Enter");
    const site = preview.frameLocator('iframe[title="lab"]');
    await site.getByRole("cell", { name: "Sep" }).waitFor({ timeout: 90_000 });
    await site.getByText("7 months have 15 °C or more.").waitFor();
    await site.getByRole("heading", { name: "Warm months" }).scrollIntoViewIfNeeded();
    await site.locator("html").evaluate((html) => html.scrollTo(0, 260));
  }),
];
