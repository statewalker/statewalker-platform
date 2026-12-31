import { expect, it } from "vitest";
import { filePath, fileTitle } from "../../src/shell/tab-titles.js";

const a = "editor:resource://notes/docs/plan.md";
const b = "editor:resource://notes/old/plan.md";
const other = "editor:resource://web/docs/plan.md";

it("a file's tab is its name; more only where two are alike", () => {
  expect(fileTitle(a, [a, "editor:resource://notes/docs/list.md"])).toBe("plan.md");
  expect(fileTitle(a, [a, b])).toBe("plan.md · docs");
  expect(fileTitle(a, [a, other])).toBe("plan.md · notes");
  expect(fileTitle(a, [a, b, other])).toBe("plan.md · docs · notes");
  const rich = `${a}#org.statewalker.portable-text/rich-text`;
  expect(fileTitle(rich, [rich])).toBe("plan.md");
  expect(fileTitle(rich, [a, rich])).toBe("plan.md · rich-text");
  // as the editor calls itself
  expect(fileTitle(rich, [a, rich], "Rich Text")).toBe("plan.md · Rich Text");
  expect(fileTitle(a, [a, rich], "Code")).toBe("plan.md");
  expect(fileTitle("explorer", [a])).toBeUndefined();
});

it("its whole path is the tooltip, with a project that is not the page's home", () => {
  expect(filePath(a, "notes")).toBe("docs/plan.md");
  expect(filePath(a)).toBe("docs/plan.md · notes");
  expect(filePath("explorer")).toBeUndefined();
});
