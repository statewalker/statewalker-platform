// The client half (statewalker-root#831): the page names no fragment's views (#836), so this one
// tells it the tab of HELLO_VIEW: the title the view object gives in the interface language, its
// icon, and where it goes. The fragment declares it, and the file is in the package.

import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { HELLO_VIEW } from "../src/api.js";
import { activate } from "../src/client.js";
import fragment from "../src/index.js";

test("its client half is declared and in the package", () => {
  expect(fragment.client?.source).toBeDefined();
  expect(
    existsSync(new URL(fragment.client?.source ?? "", new URL("../src/", import.meta.url))),
  ).toBe(true);
});

test("it describes its surface: the title from the view object, the icon, the zone", () => {
  // biome-ignore lint/suspicious/noExplicitAny: a recording renderer
  const surfaces: any[] = [];
  activate({ define: () => {}, surface: (info) => surfaces.push(info) });
  const info = surfaces.find((s) => s.match === HELLO_VIEW);
  expect(info).toBeDefined();
  expect(info.icon).toBe("globe");
  expect(info.zone).toBe("main");
  const t = (_k: string, english: string) => english;
  expect(info.title(HELLO_VIEW, { title: "Translated" }, t)).toBe("Translated");
  expect(info.title(HELLO_VIEW, undefined, t)).toBe("Hello");
});
