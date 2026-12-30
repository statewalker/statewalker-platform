// The parts of a panel have no frame: a title with its actions, the content, and a line from the
// part before.

import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  Section,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
} from "../src/index.js";

it("draws a part of a panel without border, shadow or rounded corners", () => {
  const { container } = render(
    <Section className="gap-3">
      <SectionHeader>
        <SectionTitle>Builds</SectionTitle>
        <SectionDescription>One project</SectionDescription>
      </SectionHeader>
      <SectionContent>web</SectionContent>
    </Section>,
  );
  const parts = [...container.querySelectorAll("[data-slot]")];
  expect(parts.map((e) => e.getAttribute("data-slot"))).toEqual([
    "section",
    "section-header",
    "section-title",
    "section-description",
    "section-content",
  ]);
  for (const part of parts)
    expect([...part.classList].filter((c) => /^(border|shadow|rounded)/.test(c))).toEqual([]);
  // the caller's classes win
  expect(parts[0]?.classList).toContain("gap-3");
  expect(parts[0]?.classList).not.toContain("gap-2");
});
