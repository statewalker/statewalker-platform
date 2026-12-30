// The fragment's contract as a package, and its texts in every language.

import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";
import de from "../src/l10n/de.json" with { type: "json" };
import fr from "../src/l10n/fr.json" with { type: "json" };
import ru from "../src/l10n/ru.json" with { type: "json" };

const commands = [api.AddPage, api.AddText, api.ReadAgain];

test("its id is its api's; agents may run its commands, which write", () => {
  expect(fragment.id).toBe(api.ID);
  expect(contractProblems(api)).toEqual([]);
  for (const command of commands) {
    expect(command.id.startsWith(`${api.ID}/`)).toBe(true);
    expect(command.expose).toEqual(["agent", "mcp"]);
    // (an agent's policy asks its person before a write)
    expect(command.access ?? "write").toBe("write");
  }
});

test("the runtime half stands alone: no version, no server part, its contributions as data", () => {
  expect(fragment.version).toBeUndefined();
  expect(fragment.server).toBeUndefined();
  expect(declaredContributions(fragment)?.length).toBe(9);
  expect(fragment.client).toEqual({ source: "client.ts", components: [api.EBOOK_READER] });
});

test("every declared error is said in every language", () => {
  const codes = new Set(commands.flatMap((c) => Object.keys(c.errors ?? {})));
  for (const texts of [de, fr, ru] as Record<string, string>[]) {
    expect(Object.keys(texts).sort()).toEqual(Object.keys(de).sort());
    for (const code of codes) expect(texts[`error.${code}`], code).toBeTruthy();
  }
});
