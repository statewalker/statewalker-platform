// "The roof", combination A of docs/use-cases.md: S1, S3, D1, F1, K2 and K1 in one workspace, one
// after another, by the commands behind the menus, each person as themselves. Each use case ends
// with its "Done when", and what must hold between them is followed to the end: the offer as it was
// agreed is found, seen by Bob, and is in the second copy.

import { readFileSync } from "node:fs";
import { localHost } from "@statewalker/core.host.node";
import { afterAll, beforeAll, expect, test } from "vitest";
import { kitchenSinkApp } from "../application.ts";
import { catalog } from "../catalog.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };

// biome-ignore lint/suspicious/noExplicitAny: the commands' answers, as JSON
type Json = any;

const RT = "alice/the-roof";
const NOTES = "resource://notes";
const OFFER = `${NOTES}/documents/roof-offer.docx`;
const AGREED = `${NOTES}/documents/roof-offer-agreed.docx`;
const VERSIONS = "org.statewalker.doc-versions";
const SYNC = "org.statewalker.folder-sync";

const h = localHost(catalog);
const tokens: Record<string, string> = {};

/** Runs a command as this person, as their page does. */
async function as(person: "alice" | "bob", id: string, args: Json = {}): Promise<Json> {
  const res = await h.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${tokens[person]}`, "content-type": "application/json" },
      body: JSON.stringify({ name: RT, args: [id, args] }),
    }),
  );
  const answer = await res.text();
  if (!res.ok) throw new Error(`${id} as ${person}: ${res.status} ${answer}`);
  return JSON.parse(answer).value;
}
const alice = (id: string, args?: Json) => as("alice", id, args);
const bob = (id: string, args?: Json) => as("bob", id, args);

/** Reads until `ok`, for what goes on in the background. */
async function until(read: () => Promise<Json>, ok: (v: Json) => boolean): Promise<Json> {
  let v: Json;
  for (let i = 0; i < 100; i++) {
    v = await read();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`still not so: ${JSON.stringify(v).slice(0, 500)}`);
}

const sample = (path: string) =>
  readFileSync(new URL(`../web/assets/samples/${path}`, import.meta.url)).toString("base64");
const bring = (uri: string, path: string) =>
  alice("system.files/write", { uri, base64: sample(path) });
/** The text of a document, for this person. */
const words = async (who: typeof alice, uri: string): Promise<string> =>
  (await who("system.files/read-document", { uri })).markdown;
const text = async (who: typeof alice, uri: string): Promise<string> =>
  (await who("system.files/read", { uri })).text;
const names = async (uri: string) =>
  (await alice("system.files/list", { uri })).entries.map((e: Json) => e.name).sort();
const found = async (query: string): Promise<string[]> =>
  (await alice("org.statewalker.search/search", { query })).results.map((r: Json) => r.uri);
const versions = async (who: typeof alice) =>
  (await who(`${VERSIONS}/versions`, { uri: OFFER })).versions;

beforeAll(async () => {
  for (const person of ["alice", "bob"]) tokens[person] = await h.login(person);
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: kitchenSinkApp.id,
    mounts: ["notes"],
  });
  for (const path of samples) await bring(`${NOTES}/${path}`, path);
}, 60_000);
afterAll(() => h.sleep());

test("S1: the help tells her how to do one thing, and the first screen comes back", async () => {
  const { pages } = await alice("system.help/find", { query: "keep a version of a document" });
  expect(pages.length).toBeGreaterThan(0);
  expect(await text(alice, `${NOTES}/welcome.md`)).not.toBe("");
});

test("S3: her papers are in a folder, and none is replaced without her choice", async () => {
  const permits = `${NOTES}/Permits`;
  await bring(`${permits}/letter.docx`, "documents/roof-offer.docx");
  await bring(`${permits}/costs.xlsx`, "documents/budget.xlsx");
  await alice("system.files/rename", { uri: `${permits}/letter.docx`, name: "permit.docx" });
  await expect(
    alice("system.files/rename", { uri: `${permits}/costs.xlsx`, name: "permit.docx" }),
  ).rejects.toThrow(/exist/);
  expect(await names(permits)).toEqual(["costs.xlsx", "permit.docx"]);
  const { base64 } = await alice("system.files/download", { uri: `${permits}/permit.docx` });
  expect(base64).toBe(sample("documents/roof-offer.docx"));
});

test("D1: the offer as agreed keeps its name through a change, and both come back", async () => {
  const agreed = await alice(`${VERSIONS}/save`, { uri: OFFER, name: "Agreed" });
  await alice("system.files/edit-document", {
    uri: OFFER,
    edits: [{ do: "replace", old: "30 April", new: "15 May" }],
  });
  const later = await alice(`${VERSIONS}/save`, { uri: OFFER });
  const { changes } = await alice(`${VERSIONS}/compare`, {
    uri: OFFER,
    from: agreed.id,
    to: later.id,
  });
  expect(changes.map((c: Json) => c.path)).toContain("word/document.xml");
  await alice(`${VERSIONS}/restore`, { uri: OFFER, id: agreed.id });
  expect(await words(alice, OFFER)).toContain("30 April");
  await alice(`${VERSIONS}/restore`, { uri: OFFER, id: later.id });
  expect(await words(alice, OFFER)).toContain("15 May");
  const kept = await versions(alice);
  expect(kept.find((v: Json) => v.id === agreed.id)).toMatchObject({ name: "Agreed" });
  expect(kept.map((v: Json) => v.id)).toContain(later.id);
  // what was agreed, as a document of its own: a search, a copy and a guest take documents
  await alice(`${VERSIONS}/reconstruct`, { uri: OFFER, id: agreed.id, to: AGREED });
});

test("F1: the search finds the offer, as it is and as it was agreed", async () => {
  await alice("org.statewalker.search/reindex");
  await until(
    () => found("15 May"),
    (uris) => uris.includes(OFFER),
  );
  await until(
    () => found("30 April"),
    (uris) => uris.includes(AGREED),
  );
  const all = await found("insulation");
  expect(all).toContain(OFFER);
  expect(all).toContain(AGREED);
  expect(await found("keeps the house warm")).toContain(OFFER);
});

test("K2: Bob reads what was agreed, writes once he may, and is then out", async () => {
  const roles = async () =>
    (await alice("system.members/list")).members.map((m: Json) => `${m.name}: ${m.role}`);
  const diary = `${NOTES}/cabin/diary.md`;
  await expect(words(bob, OFFER)).rejects.toThrow(/403/);
  await alice("system.members/set-role", { name: "bob", role: "viewer" });
  expect(await roles()).toEqual(["alice: owner", "bob: viewer"]);
  expect((await versions(bob)).map((v: Json) => v.name)).toContain("Agreed");
  expect(await words(bob, AGREED)).toContain("30 April");
  const edit = (who: typeof alice, old: string, now: string) =>
    who("system.files/edit", { uri: diary, edits: [{ old, new: now }] });
  await expect(edit(bob, "The roofer came.", "I came.")).rejects.toThrow(/403/);
  await alice("system.members/set-role", { name: "bob", role: "editor" });
  expect(await roles()).toEqual(["alice: owner", "bob: editor"]);
  await Promise.all([
    edit(bob, "The roofer came.", "The roofer came, and Bob with him."),
    edit(alice, "Order the windows", "Order the four windows"),
  ]);
  const now = await text(alice, diary);
  expect(now).toContain("and Bob with him");
  expect(now).toContain("the four windows");
  await alice("system.members/remove", { name: "bob", confirm: false });
  expect(await roles()).toEqual(["alice: owner"]);
  await expect(words(bob, OFFER)).rejects.toThrow(/403/);
});

test("K1: a second copy holds what was agreed, and stays whole once it is stopped", async () => {
  const [left, right] = [`${NOTES}/documents`, "resource://backup/documents"];
  await alice("system.files/mount", { name: "backup", backend: "sqlite", root: "backup" });
  const { pair } = await alice(`${SYNC}/pair`, { a: left, b: right, create: true });
  const folders = () => alice("org.statewalker.compare/folders", { left, right });
  const same = async () => {
    await until(folders, ({ files }) => files.length === 0);
    expect(await names(right)).toEqual(await names(left));
  };
  await same();
  await alice(`${SYNC}/unpair`, { id: pair.id, confirm: false });

  // changed in both while nothing keeps them the same: she chooses
  await alice("system.files/write", { uri: `${left}/costs.csv`, text: "roof,100\n" });
  await alice("system.files/write", { uri: `${right}/costs.csv`, text: "roof,120\n" });
  const again = await alice(`${SYNC}/pair`, { a: left, b: right });
  await until(
    () => alice(`${SYNC}/list`),
    ({ pairs }) => pairs[0].conflicts.includes("costs.csv"),
  );
  await alice(`${SYNC}/resolve`, { uri: `${left}/costs.csv`, keep: "other" });
  await until(
    () => text(alice, `${left}/costs.csv`),
    (t) => t.includes("120"),
  );
  await same();
  await alice(`${SYNC}/unpair`, { id: again.pair.id, confirm: false });
  expect(await names(right)).toEqual(await names(left));
  expect(await words(alice, `${right}/roof-offer-agreed.docx`)).toContain("30 April");
  expect(await words(alice, `${right}/roof-offer.docx`)).toContain("15 May");
});
