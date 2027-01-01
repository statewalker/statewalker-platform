// What a report is made of, shape by shape: what the model is asked for, its answer read, and the
// page written. All that a report says is in its `units`, each with the facts it rests on; the
// layout only says where each stands, so one check serves every shape, and what fails it is left
// out wherever it is.

import type { JsonSchema } from "@statewalker/core.sdk";
import {
  type Computed,
  codeCheck,
  escaped,
  type Fact,
  type Statement,
} from "@statewalker/fragment.sites/checked";
import type { Shape } from "./api.js";

/** One thing said, and the facts it rests on. */
export interface Unit extends Statement {
  /** What is to be judged, where `text` alone does not say it (a table's cell). */
  claim?: string;
  /** What whoever judges the claim is to know of it. */
  note?: string;
}

/** A unit that is left out, and why. */
export interface LeftOut {
  unit: number;
  reason: string;
}

/** Where the units stand, by their numbers. */
export type Layout =
  | { shape: "text"; sections: { title: string; paragraphs: number[][] }[] }
  | { shape: "questions"; items: { question: string; answer: number[] }[] }
  | { shape: "timeline"; items: { sort: string; when: string; unit: number }[] }
  | { shape: "table"; columns: string[]; rows: (number | null)[][] }
  | { shape: "quiz"; items: { question: string; options: string[]; right: number; unit: number }[] }
  | { shape: "map"; nodes: { unit: number; parent: number }[] };

export interface Draft {
  units: Unit[];
  layout: Layout;
  /** The units code has refused already. */
  failed: LeftOut[];
}

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((v): v is Row => !!v && typeof v === "object") : [];
const text = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
const texts = (value: unknown) => (Array.isArray(value) ? value.map(text) : []);

const str = { type: "string" } as const;
const int = { type: "integer" } as const;
const list = (items: JsonSchema) => ({ type: "array" as const, items });
const object = (properties: Record<string, JsonSchema>, required = Object.keys(properties)) => ({
  type: "object" as const,
  properties,
  required,
});
const FACTS = { ...list(int), description: "The numbers of the facts it rests on" };
const COMPUTED = {
  ...object({ op: { enum: ["sum", "difference", "count"] }, of: list(str), result: str }),
  description:
    "For a total or a difference that no fact states: the numbers it is made of as the facts write them, and the result as the text writes it",
};
const STATEMENT = object(
  { text: { ...str, description: "One sentence" }, facts: FACTS, computed: COMPUTED },
  ["text", "facts"],
);

/** What the model answers with: the schema, whose first field is what must be there. */
export const SCHEMAS: Record<Shape, { schema: ReturnType<typeof object>; how: string }> = {
  text: {
    schema: object({
      sections: list(
        object({ title: str, paragraphs: list(object({ statements: list(STATEMENT) })) }),
      ),
    }),
    how: "Answer with sections; a section has paragraphs, a paragraph its sentences.",
  },
  questions: {
    schema: object({ questions: list(object({ question: str, answer: list(STATEMENT) })) }),
    how: "Answer with questions, each with the sentences of its answer.",
  },
  timeline: {
    schema: object({
      events: list(
        object({
          date: { ...str, description: "YYYY, YYYY-MM or YYYY-MM-DD, to sort by" },
          when: { ...str, description: "The date as the facts write it" },
          text: { ...str, description: "What happened, in one sentence" },
          facts: FACTS,
        }),
      ),
    }),
    how: "Answer with events. Leave out what no fact dates.",
  },
  table: {
    schema: object({
      rows: list(
        list(
          object(
            {
              text: { ...str, description: "A few words, or empty" },
              facts: FACTS,
              computed: COMPUTED,
            },
            ["text", "facts"],
          ),
        ),
      ),
      columns: list(str),
    }),
    how: 'Answer with "columns", their titles, and "rows": each has a cell for every column, in their order. The first cell of a row is the name of what it is about, and nothing more. A cell no fact fills is empty: write no "unknown" there.',
  },
  quiz: {
    schema: object({
      questions: list(
        object({
          question: str,
          options: list(str),
          right: { ...int, description: "The number of the right option, from 1" },
          why: { ...str, description: "Why it is right, in one sentence" },
          facts: FACTS,
        }),
      ),
    }),
    how: "Answer with questions. The facts must prove the right option, and that each other one is wrong.",
  },
  map: {
    schema: object({
      nodes: list(
        object({
          text: { ...str, description: "One to five words" },
          parent: {
            ...int,
            description: "The number of the node it is under, from 1; 0 for a main subject",
          },
          facts: FACTS,
        }),
      ),
    }),
    how: "Answer with nodes, each after the one it is under.",
  },
};

const OPS = ["sum", "difference", "count"];

/** The model's answer as a draft; what names no fact, or numbers its facts do not hold, is refused
 * at once. */
export function draftOf(
  shape: Shape,
  answer: Record<string, unknown>,
  facts: readonly Fact[],
): Draft {
  const units: Unit[] = [];
  const failed: LeftOut[] = [];
  const known = new Map(facts.map((f) => [f.id, f]));
  /** Adds what a row says; undefined when it says nothing. */
  const add = (
    row: Row,
    said = text(row.text),
    more: Pick<Unit, "claim" | "note"> = {},
  ): number | undefined => {
    if (!said) return undefined;
    const ids = (Array.isArray(row.facts) ? row.facts : []).flatMap(
      (n) => facts[Number(n) - 1]?.id ?? [],
    );
    const c = row.computed as Row | undefined;
    const computed: Computed | undefined =
      c && typeof c === "object" && OPS.includes(String(c.op))
        ? { op: c.op as Computed["op"], of: texts(c.of), result: text(c.result) }
        : undefined;
    const unit: Unit = {
      text: said,
      facts: [...new Set(ids)],
      ...(computed && { computed }),
      ...more,
    };
    const reason = codeCheck(unit, known, () => true);
    if (reason) failed.push({ unit: units.length, reason });
    return units.push(unit) - 1;
  };
  const all = (of: unknown) => rows(of).flatMap((row) => add(row) ?? []);
  const layout = ((): Layout => {
    switch (shape) {
      case "text":
        return {
          shape,
          sections: rows(answer.sections).map((section) => ({
            title: text(section.title),
            paragraphs: rows(section.paragraphs).map((p) => all(p.statements)),
          })),
        };
      case "questions":
        return {
          shape,
          items: rows(answer.questions).map((q) => ({
            question: text(q.question),
            answer: all(q.answer),
          })),
        };
      case "timeline":
        return {
          shape,
          items: rows(answer.events).flatMap((event) => {
            const when = text(event.when) || text(event.date);
            const said = text(event.text);
            // the date is checked with what happened, and stands beside it on the page
            const unit = said && when ? add(event, `${when}: ${said}`) : undefined;
            if (unit === undefined) return [];
            (units[unit] as Unit).claim = `${when}: ${said}`;
            (units[unit] as Unit).text = said;
            return [{ sort: text(event.date) || when, when, unit }];
          }),
        };
      case "table": {
        const columns = texts(answer.columns);
        return {
          shape,
          columns,
          rows: (Array.isArray(answer.rows) ? answer.rows : []).map((row) => {
            const cells = rows(row);
            const name = text(cells[0]?.text);
            return columns.map((column, i) => {
              const said = text(cells[i]?.text);
              const more = i
                ? {
                    claim: `${name}, ${column}: ${said}`,
                    note: `It is a cell of a table, in the row “${name}” and the column “${column}”. The names of the row and the column are judged apart: judge what the cell says, and that it is said of what the row names.`,
                  }
                : {};
              return add(cells[i] ?? {}, said, more) ?? null;
            });
          }),
        };
      }
      case "quiz":
        return {
          shape,
          items: rows(answer.questions).flatMap((q) => {
            const options = texts(q.options).filter(Boolean);
            const right = Number(q.right) - 1;
            const question = text(q.question);
            const answered = options[right];
            if (!question || options.length < 2 || !answered) return [];
            const why = text(q.why) || answered;
            const others = options.filter((_, i) => i !== right).join("; ");
            const unit = add(q, why, {
              claim: `${why} So of "${question}" the right answer is "${answered}", and these are wrong: ${others}.`,
            });
            return unit === undefined ? [] : [{ question, options, right, unit }];
          }),
        };
      case "map": {
        // by the numbers the model gave: a node under one that is not there, or not yet, is a main one
        const nodes: { unit: number; parent: number }[] = [];
        const placed = new Map<number, number>();
        for (const [i, node] of rows(answer.nodes).entries()) {
          const parent = placed.get(Number(node.parent) - 1) ?? -1;
          const above = nodes[parent] ? units[(nodes[parent] as { unit: number }).unit]?.text : "";
          const said = text(node.text);
          const unit = add(node, said, {
            claim: `The texts speak of ${above ? `${above}: ` : ""}${said}.`,
          });
          if (unit === undefined) continue;
          placed.set(i, nodes.push({ unit, parent }) - 1);
        }
        return { shape, nodes };
      }
    }
  })();
  return { units, layout, failed };
}

/** What a page says in the words of its reader's language. */
export interface PageWords {
  answers: string;
  sources: string;
  /** What a cell shows whose words were left out. */
  leftOut: string;
}

/** The page's text: its body, and a table's rows as CSV. `cite` writes the numbers of a unit's
 * sources. A unit in `failed` is not there, nor what held nothing else. */
export function bodyOf(
  title: string,
  { units, layout }: Pick<Draft, "units" | "layout">,
  failed: ReadonlySet<number>,
  cite: (unit: Unit) => string,
  words: PageWords,
): { body: string; csv?: string } {
  const stands = (n: number | null): n is number => n !== null && !failed.has(n) && !!units[n];
  const say = (n: number) => {
    const unit = units[n] as Unit;
    return `${escaped(unit.text)} ${cite(unit)}`.trim();
  };
  const said = (all: readonly number[]) => all.filter(stands).map(say).join(" ");
  switch (layout.shape) {
    case "text":
      return {
        body: layout.sections
          .flatMap((section) => {
            const paragraphs = section.paragraphs.map(said).filter(Boolean);
            if (!paragraphs.length) return [];
            return [...(section.title ? [`## ${escaped(section.title)}`] : []), ...paragraphs];
          })
          .join("\n\n"),
      };
    case "questions":
      return {
        body: layout.items
          .flatMap(({ question, answer }) => {
            const text = said(answer);
            return question && text ? [`## ${escaped(question)}`, text] : [];
          })
          .join("\n\n"),
      };
    case "timeline":
      return {
        body: layout.items
          .filter(({ unit }) => stands(unit))
          .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
          .map(({ when, unit }) => `- **${escaped(when)}**: ${say(unit)}`)
          .join("\n"),
      };
    case "table": {
      const { columns } = layout;
      // a row without its name says nothing of anything
      const kept = layout.rows.filter((row) => stands(row[0] ?? null));
      if (!kept.length || !columns.length) return { body: "" };
      const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
      const cells = (row: (number | null)[], one: (n: number) => string, out = "") =>
        row.map((n) => (stands(n) ? one(n) : n === null ? "" : out));
      return {
        body: [
          line(columns.map(escaped)),
          line(columns.map(() => "---")),
          ...kept.map((row) => line(cells(row, say, `*${escaped(words.leftOut)}*`))),
        ].join("\n"),
        csv: `${[columns, ...kept.map((row) => cells(row, (n) => (units[n] as Unit).text))]
          .map((row) => row.map(csvCell).join(","))
          .join("\r\n")}\r\n`,
      };
    }
    case "quiz": {
      const items = layout.items.filter(({ unit }) => stands(unit));
      if (!items.length) return { body: "" };
      const letter = (i: number) => String.fromCharCode(65 + i);
      return {
        body: [
          ...items.map(
            ({ question, options }, i) =>
              `### ${i + 1}. ${escaped(question)}\n\n${options.map((o, n) => `- ${letter(n)}. ${escaped(o)}`).join("\n")}`,
          ),
          `## ${words.answers}`,
          items
            .map(
              ({ options, right, unit }, i) =>
                `${i + 1}. **${letter(right)}. ${escaped(options[right] ?? "")}** ${say(unit)}`,
            )
            .join("\n"),
        ].join("\n\n"),
      };
    }
    case "map":
      return { body: mapOf(title, layout.nodes, units, stands, say) };
  }
}

/** A cell of a CSV file; one a spreadsheet would run as a formula is text. */
const csvCell = (cell: string) => {
  const safe = /^[=+\-@\t]/.test(cell) && !/^[+-]?[\d.,\s]+%?$/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The words of a node as Mermaid takes them: between quotes, with nothing that ends them. */
const nodeText = (text: string) =>
  text
    .replace(/["`\\<>#;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A mind map as a Mermaid diagram, and the same as a list, whose lines name their sources. The
 * diagram is written by code: whatever the words are, it can be drawn. */
function mapOf(
  title: string,
  nodes: readonly { unit: number; parent: number }[],
  units: readonly Unit[],
  stands: (n: number) => boolean,
  say: (n: number) => string,
): string {
  const diagram = [`mindmap`, `  root(("${nodeText(title)}"))`];
  const lines: string[] = [];
  const under = (parent: number, depth: number) => {
    for (const [i, node] of nodes.entries()) {
      if (node.parent !== parent) continue;
      const here = stands(node.unit);
      if (here) {
        const label = nodeText(units[node.unit]?.text ?? "");
        diagram.push(`${"  ".repeat(depth + 2)}n${i}["${label || "…"}"]`);
        lines.push(`${"  ".repeat(depth)}- ${say(node.unit)}`);
      }
      // what is under one left out stands in its place
      under(i, here ? depth + 1 : depth);
    }
  };
  under(-1, 0);
  return lines.length ? `\`\`\`mermaid\n${diagram.join("\n")}\n\`\`\`\n\n${lines.join("\n")}` : "";
}
