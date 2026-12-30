// The recipes: those shipped, and a project's own, each a Markdown file `<name>.recipe.md` whose
// properties say its title and its shape, and whose text what to make.

import { frontMatterOf } from "@statewalker/system.files/embeds";
import { SHAPES, type Shape } from "./api.js";

export interface FullRecipe {
  id: string;
  title: string;
  description?: string;
  shape: Shape;
  instructions: string;
}

/** The longest instructions of a recipe, in letters. */
const MAX = 8000;

export const SHIPPED: readonly FullRecipe[] = [
  {
    id: "summary",
    title: "Summary",
    description: "What the documents say, the most important first",
    shape: "text",
    instructions:
      "A summary for someone who has not read the documents. It begins with a short section that says what they are about and what matters most, then has a section for each main subject.",
  },
  {
    id: "questions",
    title: "Questions and Answers",
    description: "What a reader would ask, answered",
    shape: "questions",
    instructions:
      "The 8 to 15 questions a reader of these documents would ask first, from the most general to the most detailed, each answered in one to four sentences.",
  },
  {
    id: "timeline",
    title: "Timeline",
    description: "What happened, or will, and when",
    shape: "timeline",
    instructions: "Every event, decision and deadline that the documents date, in order.",
  },
  {
    id: "table",
    title: "Comparison Table",
    description: "The things the documents describe, side by side",
    shape: "table",
    instructions:
      "A table that compares the main things of one kind that the documents describe (offers, products, methods, studies, people): a row for each, its name in the first column, and in the others the three to six properties that tell them apart.",
  },
  {
    id: "quiz",
    title: "Quiz",
    description: "Questions with choices, and the answers at the end",
    shape: "quiz",
    instructions:
      "10 questions that test whether a reader has understood the documents, from easy to hard, each with four choices of the same length and kind, of which exactly one is right.",
  },
  {
    id: "map",
    title: "Mind Map",
    description: "The subjects of the documents and how they hang together",
    shape: "map",
    instructions:
      "A mind map of the documents: four to seven main subjects, under each what belongs to it, two or three levels deep, each in one to five words.",
  },
];

const isShape = (value: unknown): value is Shape => SHAPES.includes(value as Shape);
const unquoted = (text: string) => {
  const t = text.trim();
  return /^(["']).*\1$/.test(t) && t.length > 1 ? t.slice(1, -1) : t;
};

/** A property of one line in the properties of a page. */
export const propertyOf = (front: string, name: string): string | undefined => {
  const line = front.split("\n").find((l) => l.startsWith(`${name}:`));
  return line === undefined ? undefined : unquoted(line.slice(name.length + 1));
};

/** The recipe a file holds; undefined when it says nothing to make. */
export function recipeOf(uri: string, text: string): FullRecipe | undefined {
  const { front, body } = frontMatterOf(text);
  const shape = propertyOf(front, "shape") ?? "text";
  const instructions = body.trim().slice(0, MAX);
  if (!isShape(shape) || !instructions) return undefined;
  const name = decodeURIComponent(uri.slice(uri.lastIndexOf("/") + 1)).replace(/\.recipe\.md$/, "");
  const description = propertyOf(front, "description");
  return {
    id: uri,
    title: propertyOf(front, "title") || name,
    ...(description && { description }),
    shape,
    instructions,
  };
}
