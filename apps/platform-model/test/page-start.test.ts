// What the page does when it starts a runtime of one of this host's applications
// (web/page-start.ts, statewalker-root#846): the header's name is the application's brand, and a
// new runtime gets sample files only when the application has the files fragment (the template
// application has none: seeding it failed the page's boot with `No command "system.files/write"`).

import { expect, test } from "vitest";
import { filesApp } from "../apps/files.ts";
import { notesApp } from "../apps/notes.ts";
import { templateApp } from "../apps/template.ts";
import { applicationOf, firstFiles } from "../web/page-start.ts";

test("the application named in the address, the files application without one", () => {
  expect(applicationOf(null)).toBe(filesApp);
  expect(applicationOf("org.statewalker.app.template")).toBe(templateApp);
  expect(applicationOf("org.example.unknown")).toBe(filesApp);
});

test("sample files only for an application with the files fragment", () => {
  expect(Object.keys(firstFiles(filesApp)).length).toBeGreaterThan(0);
  expect(Object.keys(firstFiles(notesApp)).length).toBeGreaterThan(0);
  expect(firstFiles(templateApp)).toEqual({});
});

test("each application's brand names the page", () => {
  expect(templateApp.branding?.title).toBe("Template");
  expect(notesApp.branding?.title).toBe("Notes");
  expect(filesApp.branding?.title).toBeTruthy();
});
