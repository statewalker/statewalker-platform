import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "../src/internal/components/badge.js";
import { fileIconName, Icon, setAssetBase } from "../src/internal/components/icon.js";

describe("Icon", () => {
  it("draws a Lucide icon by name, coloured unless plain", () => {
    const { container } = render(<Icon name="folder" />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("data-icon")).toBe("folder");
    expect(svg?.getAttribute("class")).toContain("text-");
    const plain = render(<Icon name="folder" plain />).container.querySelector("svg");
    expect(plain?.getAttribute("class")).not.toContain("text-amber");
  });

  it("draws the chat's and the wiki's icons (statewalker-platform#313)", () => {
    for (const [name, lucide] of [
      ["messages-square", "lucide-messages-square"],
      ["send", "lucide-send"],
      ["library", "lucide-library"],
      ["quote", "lucide-quote"],
    ]) {
      const svg = render(<Icon name={name as string} />).container.querySelector("svg");
      expect(svg?.getAttribute("class")).toContain(lucide);
    }
  });

  it("draws an office file as a page with a letter, in its suite's colour", () => {
    const letters = ["file-word", "file-excel", "file-slides"].map((name) => {
      const svg = render(<Icon name={name} />).container.querySelector("svg");
      expect(svg?.getAttribute("class")).toMatch(/text-(blue|green|orange)-/);
      return svg?.querySelector("path:last-child")?.getAttribute("d");
    });
    expect(new Set(letters).size).toBe(3);
  });

  it("draws an unknown name as a plain file", () => {
    const { container } = render(<Icon name="no-such-icon" />);
    expect(container.querySelector("svg")?.getAttribute("data-icon")).toBe("no-such-icon");
    expect(container.querySelector("svg")?.getAttribute("class")).toContain("lucide-file");
  });

  it("draws a name with a slash as an asset mask, relative to the asset base", () => {
    setAssetBase(new URL("https://example.test/build/"));
    const { container } = render(<Icon name="fragments/x/assets/a.svg" />);
    const span = container.querySelector("span");
    expect(span?.style.mask).toContain("https://example.test/build/fragments/x/assets/a.svg");
  });

  it("names a file's icon by its extension", () => {
    expect(fileIconName("a.md")).toBe("file-type");
    expect(fileIconName("a.JSON")).toBe("file-json");
    expect(fileIconName("a.png")).toBe("file-image");
    expect(fileIconName("a.ts")).toBe("file-code");
    expect(fileIconName("a.txt")).toBe("file-text");
    expect(fileIconName("a.csv")).toBe("file-spreadsheet");
    for (const name of ["a.docx", "a.DOC", "a.odt"]) expect(fileIconName(name)).toBe("file-word");
    for (const name of ["a.xlsx", "a.xlsm", "a.ods"]) expect(fileIconName(name)).toBe("file-excel");
    for (const name of ["a.pptx", "a.odp"]) expect(fileIconName(name)).toBe("file-slides");
    expect(fileIconName("a.bin")).toBe("file");
  });
});

describe("Badge", () => {
  it("renders its text with a variant", () => {
    const el = render(<Badge variant="secondary">v1</Badge>).getByText("v1");
    expect(el.getAttribute("data-slot")).toBe("badge");
    expect(el.className).toContain("bg-secondary");
  });
});
