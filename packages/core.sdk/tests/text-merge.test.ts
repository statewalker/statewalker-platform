// Two people's changes of one text, put together (#915).
import { describe, expect, it } from "vitest";
import { mergeTexts, type TextEdit, textEdits } from "../src/text-merge.js";

const applied = (text: string, edits: readonly TextEdit[]) =>
  [...edits].reverse().reduce((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);

describe("mergeTexts", () => {
  const cases: [name: string, base: string, mine: string, theirs: string, both: string][] = [
    ["different lines", "a\nb\nc\n", "a1\nb\nc\n", "a\nb\nc2\n", "a1\nb\nc2\n"],
    ["one of them alone", "a", "a", "ab", "ab"],
    ["the same change", "a b", "a x b", "a x b", "a x b"],
    ["the same place, both typing", "end.", "end. Mine", "end. Theirs", "end. Theirs Mine"],
    ["one ahead of the other", "", "Hello", "Hel", "Hello"],
    ["the same word", "cat", "cats", "cart", "carts"],
    [
      "typing in a line the other rewrote",
      "one two three",
      "one two2 three",
      "1 two 3",
      "1 two2 3",
    ],
    ["typing in what the other deleted", "a word b", "a wordy b", "a b", "a yb"],
    ["the last line, taken away and written on", "a\nb", "a\nbc", "a", "ac"],
  ];
  it.each(cases)("%s", (_, base, mine, theirs, both) => {
    expect(mergeTexts(base, mine, theirs)).toBe(both);
  });

  it("keeps every letter two people type at random places of a text", () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let round = 0; round < 300; round++) {
      const base = Array.from(
        { length: random(12) },
        () => ["roof ", "larch, ", "\n"][random(3)],
      ).join("");
      const typed = (letters: string) => {
        let text = base;
        for (const c of letters) {
          const at = random(text.length + 1);
          text = text.slice(0, at) + c + text.slice(at);
        }
        return text;
      };
      const both = mergeTexts(base, typed("ABC"), typed("XYZ"));
      for (const c of "ABCXYZ") expect(both, JSON.stringify([base, both])).toContain(c);
      expect(both.replace(/[A-CX-Z]/g, "")).toBe(base);
    }
  });
});

describe("textEdits", () => {
  it("gives each place apart", () => {
    const [a, b] = ["one two three four", "one 2 three four!"];
    expect(textEdits(a, b)).toEqual([
      { from: 4, to: 7, insert: "2" },
      { from: 18, to: 18, insert: "!" },
    ]);
  });
  it("cuts no character in two, and applies as it says", () => {
    for (const [a, b] of [
      ["😀", "😁"],
      ["a😀b", "a😁😀b"],
      ["", "x"],
      ["x", ""],
      ["x\ny", "x\nz\ny"],
    ] as const) {
      const edits = textEdits(a, b);
      expect(applied(a, edits)).toBe(b);
      for (const e of edits) expect(e.insert).toBe(e.insert.toWellFormed());
    }
  });
});
