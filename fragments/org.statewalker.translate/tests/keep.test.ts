// Which pieces of two documents are the same, what of a person's words fits a changed original, and
// the table of terms.

import { expect, test } from "vitest";
import { takenApart } from "../src/documents.js";
import { aligned, fingerprint, fitted, frameOf, type Made, planOf, printsOf } from "../src/keep.js";
import type { Piece, Taken } from "../src/marks.js";
import { Terms, termsOf, unfollowed } from "../src/terms.js";

const pairs = (a: string, b: string) => [...aligned([...a], [...b])].map(([i, j]) => `${i}${j}`);

test("pieces are paired by what is the same around them", () => {
  expect(pairs("abc", "abc")).toEqual(["00", "11", "22"]);
  // one is new, one is gone, one has changed
  expect(pairs("abc", "axbc")).toEqual(["00", "12", "23"]);
  expect(pairs("abc", "ac")).toEqual(["00", "21"]);
  expect(pairs("abc", "axc")).toEqual(["00", "11", "22"]);
  // the same one many times
  expect(pairs("--a--", "--b--")).toEqual(["00", "11", "44", "33", "22"]);
  expect(pairs("", "ab")).toEqual([]);
  // moved: the longest row that keeps its order
  expect(pairs("abcd", "bcda").sort()).toEqual(["10", "21", "32"]);
  const many = Array.from({ length: 40_000 }, (_, i) => String(i % 30_000));
  expect(aligned(many, [...many.slice(5), "new"]).size).toBeGreaterThan(20_000);
});

test("a person's words keep the original's marks by what they stand for", () => {
  const piece = (text: string) => takenApart("a.md", text).pieces[0] as Piece;
  const original = piece("See [one](1.md), **bold** and [two](2.md).\n");
  expect(original.text).toBe("See <1>one</1>, <2>bold</2> and <3>two</3>.");
  expect(fitted(piece("Erst [zwei](2.md), dann [eins](1.md).\n"), original)).toBe(
    "Erst <3>zwei</3>, dann <1>eins</1>.",
  );
  // another address, a link less, one that is new
  expect(fitted(piece("[eins](9.md), [zwei](2.md)\n"), original)).toBeUndefined();
  expect(fitted(piece("Nur [eins](1.md)\n"), original)).toBeUndefined();
  expect(fitted(piece("`x` [eins](1.md) [zwei](2.md)\n"), original)).toBeUndefined();
  expect(fitted(piece("Ganz andere, viel längere Wörter\n"), piece("Hi\n"))).toBe(
    "Ganz andere, viel längere Wörter",
  );
});

test("a table of terms is read for a language, in either direction", () => {
  const csv = "en;de;fr;note\nroof;Dach;toit;x\nACME;;;a name\ngutter;;gouttière;\n";
  expect(termsOf("t.csv", csv, "de")).toEqual([
    ["roof", "Dach"],
    ["ACME", "ACME"],
  ]);
  expect(termsOf("t.csv", csv, "fr-CA")).toHaveLength(3);
  expect(termsOf("t.csv", csv, "en", "de")).toEqual([["Dach", "roof"]]);
  // a language that it has not: only what stays is known
  expect(termsOf("t.csv", csv, "ru")).toEqual([["ACME", "ACME"]]);
  expect(termsOf("t.csv", "term,pt-BR\nroof,telhado\n", "pt")).toEqual([["roof", "telhado"]]);
  expect(
    termsOf("t.md", "# Terms\n\n| term | de |\n|---|:-:|\n| `a \\| b` | c |\n\nEnd\n", "de"),
  ).toEqual([["a | b", "c"]]);
  for (const none of ["", "a,b\nc,d\n", "roof\n"])
    expect(termsOf("t.csv", none, "de")).toBe(undefined);
});

test("terms are found as words, the longest first, and followed in any form", () => {
  const terms = new Terms([
    ["roof", "Bedachung"],
    ["roof window", "Dachfenster"],
    ["ACME", "ACME"],
    ["屋根", "Dach"],
    ["constructor", "Erbauer"],
  ]);
  const words = (text: string) => terms.of(text).map(([word]) => word);
  expect(words("The <1>Roof</1> windows, by ACME")).toEqual(["roof window", "ACME"]);
  expect(words("roofs and roofing, toString")).toEqual(["roof"]);
  expect(words("赤い屋根です")).toEqual(["屋根"]);
  const ok = (written: string, answer: string, word = "x") =>
    !unfollowed([[word, written]], answer).length;
  expect(ok("Dach", "zwei Dächer")).toBe(true);
  expect(ok("кровля", "ремонт кровли")).toBe(true);
  expect(ok("Dach", "zwei Bedeckungen")).toBe(false);
  expect(ok("ACME", "von Acme", "ACME")).toBe(false);
});

test("a translation kept before its frame was steady is still known as untouched", async () => {
  const pieces = [{ text: "Hallo" }] as Piece[];
  const taken = {
    pieces,
    write: () => new TextEncoder().encode("its bytes"),
    steady: () => "its words' places",
  } as unknown as Taken;
  const [print = ""] = await printsOf(pieces);
  const made = (frame: string): Made => ({
    ...{ uri: "a", source: "b", to: "de", use: "fast", frame },
    pieces: [[print, print, "asked"]],
  });
  const more = async (frame: string) => (await planOf(taken, taken, made(frame))).more;
  expect(await more(await frameOf(taken))).toBe(false);
  expect(await more(await fingerprint(new TextEncoder().encode("its bytes")))).toBe(false);
  expect(await more("another")).toBe(true);
});
