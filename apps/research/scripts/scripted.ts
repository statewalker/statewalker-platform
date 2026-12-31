// What the scripted model says in the application's scenario: the facts of the two offers, a table
// of them, a word for each statement it is asked to judge, what the collection is about, and what a chat's search found.

import { type ServedModel, serveModel } from "../tests/served-model.ts";

const told = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => String((part as { text?: unknown }).text ?? "")).join("\n")
      : "";

/** What the model says a set of offers is about. */
export const SUMMARY = "Offers for a new roof, with their prices, materials and dates.";
/** What it says one may ask of them first. */
export const QUESTION = "Which offer is done first?";

export const offersModel = (): Promise<ServedModel> =>
  serveModel(({ messages }) => {
    const system = messages
      .filter((m) => m.role !== "user" && m.role !== "assistant")
      .map((m) => told(m.content))
      .join("\n");
    const last = messages.at(-1);
    const user = told(last?.content);
    switch (/one call of "(\w+)"/.exec(system)?.[1]) {
      case "facts":
        return JSON.stringify({
          facts: [...user.matchAll(/^Passage (\d+)\n<file [^>]*>\n([\s\S]*?)\n<\/file>/gm)].flatMap(
            ([, passage, text = ""]) =>
              [...text.matchAll(/Offer \w: \d+ euros, \w+, done by \w+\./g)].map(([line]) => ({
                passage: Number(passage),
                statement: line,
                quote: line,
              })),
          ),
        });
      case "report": {
        const offers = [
          ...user.matchAll(/^Fact (\d+): (Offer \w): (\d+ euros), (\w+), done by (\w+)\.$/gm),
        ];
        return JSON.stringify({
          columns: ["Offer", "Price", "Roof", "Done by"],
          rows: offers.map(([, fact, ...cells]) =>
            cells.map((text) => ({ text, facts: [Number(fact)] })),
          ),
        });
      }
      case "description":
        return JSON.stringify({
          summary: SUMMARY,
          topics: ["roofing", "prices"],
          questions: [QUESTION],
        });
      case "verdicts":
        return JSON.stringify({
          verdicts: [...user.matchAll(/^Sentence (\d+):/gm)].map(([, n]) => ({
            sentence: Number(n),
            verdict: "supported",
            reason: "",
          })),
        });
    }
    // a chat's turn: its search, then what it found
    return last?.role === "tool"
      ? "Offer B is the cheaper one: 7900 euros, done by July ([offer B](resource://notes/roof/offer-b.md#offer-b)). Offer C costs 8300 euros ([offer C](resource://notes/roof/offer-c.pdf#page-2))."
      : undefined;
  });
