// The steps of an agent on a page, in words for the person: in the question whether it may, and
// over the page as they are carried out. English in the code; the sidecar translates the texts.

import type { PageStep } from "./api.js";

export const STEP_TEXTS = {
  "step.on": 'On the page of "{project}", in the preview:',
  "step.click": 'Click "{name}"',
  "step.type": 'Type "{text}" in "{name}"',
  "step.type-enter": 'Type "{text}" in "{name}" and press Enter',
  "step.choose": 'Choose "{text}" in "{name}"',
  "step.go": "Go to {path}",
  "step.phone-width": "Show the page as wide as a phone",
  "step.full-width": "Show the page at its full width",
} as const;
export type StepText = Exclude<keyof typeof STEP_TEXTS, "step.on">;

/** What `step` does, a line: `text` gives a text by its key, with its places filled. */
export function stepLine(
  step: PageStep,
  text: (key: StepText, values: Record<string, string>) => string,
): string {
  const key: StepText = step.do === "type" && step.enter ? "step.type-enter" : `step.${step.do}`;
  const line = (value = "") => value.replace(/\s+/g, " ").trim();
  // which one, where it says so: another of that name is another button
  const which = [step.role, step.nth && `#${step.nth}`].filter(Boolean).join(" ");
  return text(key, {
    name: line(step.name) + (which ? ` (${which})` : ""),
    text: line(step.text),
    path: line(step.path),
  });
}
