// Which passages are quoted to a question where no model answers (src/near.ts).

import { expect, test } from "vitest";
import { isNear, wordsOf } from "../src/near.js";

const WARRANTY = "The warranty of the dishwasher covers two years of repairs.";

test("the words that say what is asked: without small ones, the ends of long ones, accents", () => {
  expect(wordsOf("Where does the vector index persist embeddings?")).toEqual([
    "vect",
    "index",
    "persi",
    "embeddin",
  ]);
  expect(wordsOf("Où est conservé l'été 2024 ?")).toEqual(["conser", "ete", "2024"]);
  expect(wordsOf("Warum ist das so?")).toEqual([]);
});

test("a passage is near with a third of the words, a long one counting for more", () => {
  expect(isNear("How long is the warranty of the dishwasher?", WARRANTY)).toBe(true);
  expect(isNear("repaired", WARRANTY)).toBe(true);
  expect(isNear("What is the warranty period?", WARRANTY)).toBe(true);
  expect(
    isNear("Can you please tell me how long the warranty of the dishwasher lasts?", WARRANTY),
  ).toBe(true);
  expect(isNear("Which animal is the mascot?", "The mascot is an otter")).toBe(true);
  expect(isNear("What did the minister say about repairs of bridges?", WARRANTY)).toBe(false);
  // other languages, and a compound
  expect(isNear("Wie lange gilt die Garantie?", "Garantiezeit: gilt zwei Jahre")).toBe(true);
  expect(isNear("洗碗机保修", "洗碗机的保修期为两年")).toBe(true);
  // nothing to judge by
  expect(isNear("Why?", WARRANTY)).toBe(true);
});
