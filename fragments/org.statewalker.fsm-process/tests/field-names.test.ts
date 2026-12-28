// Field names as a form shows them.
import { expect, test } from "vitest";
import { fieldLabel } from "../src/field-names.js";

test("a field's name reads as words; a text stays as it is", () => {
  expect(fieldLabel("document_name")).toBe("Document name");
  expect(fieldLabel("documentName")).toBe("Document name");
  expect(fieldLabel("sourceURL")).toBe("Source URL");
  expect(fieldLabel("due-date")).toBe("Due date");
  expect(fieldLabel("Is it paid?")).toBe("Is it paid?");
  expect(fieldLabel("_")).toBe("_");
});
