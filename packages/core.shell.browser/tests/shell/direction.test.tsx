// The page's direction follows its language (statewalker/statewalker-root#911, ADR
// rtl-and-white-labelling decision 1): `dir` beside `lang` on the document, from
// `Intl.Locale(locale).getTextInfo()`, or a fixed list where the browser has none; no reload.

import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { textDirection, useDocumentLocale } from "../../src/shell/direction.js";

afterEach(cleanup);

it("reads right-to-left from the locale", () => {
  for (const tag of ["ar", "ar-EG", "he", "fa", "ur", "he-IL"])
    expect(textDirection(tag)).toBe("rtl");
  for (const tag of ["en", "fr", "de", "ru", "en-US", "zh-Hant"])
    expect(textDirection(tag)).toBe("ltr");
});

it("falls back to its own list where Intl has no text info, and to left-to-right on a bad tag", () => {
  const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
  const saved = ["getTextInfo", "textInfo"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const,
  );
  for (const [key] of saved) delete proto[key];
  try {
    expect(textDirection("ar-SA")).toBe("rtl");
    expect(textDirection("ur")).toBe("rtl");
    expect(textDirection("fa-IR")).toBe("rtl");
    expect(textDirection("he")).toBe("rtl");
    expect(textDirection("fr")).toBe("ltr");
  } finally {
    for (const [key, d] of saved) if (d) Object.defineProperty(proto, key, d);
  }
  expect(textDirection("not a tag!")).toBe("ltr");
  expect(textDirection("")).toBe("ltr");
});

it("sets lang and dir on the document, and switches both without a reload", () => {
  const html = document.documentElement;
  const { rerender } = renderHook(({ locale }) => useDocumentLocale(locale), {
    initialProps: { locale: "en" },
  });
  expect([html.lang, html.dir]).toEqual(["en", "ltr"]);
  rerender({ locale: "ar" });
  expect([html.lang, html.dir]).toEqual(["ar", "rtl"]);
  rerender({ locale: "fr" });
  expect([html.lang, html.dir]).toEqual(["fr", "ltr"]);
});

// Radix's primitives (menus and submenus, tabs, toolbars) take the page's direction from a
// DirectionProvider, not from the document (statewalker/statewalker-root#914).
it("gives the page's direction to Radix's primitives too", async () => {
  const { render } = await import("@testing-library/react");
  const { useDirection } = await import("@statewalker/core.ui.view-shadcn");
  const { PageDirection } = await import("../../src/shell/direction.js");
  const Probe = () => <span data-testid="dir">{useDirection()}</span>;
  const view = render(
    <PageDirection locale="ar">
      <Probe />
    </PageDirection>,
  );
  expect(view.getByTestId("dir").textContent).toBe("rtl");
  expect(document.documentElement.dir).toBe("rtl");
  view.rerender(
    <PageDirection locale="en">
      <Probe />
    </PageDirection>,
  );
  expect(view.getByTestId("dir").textContent).toBe("ltr");
  expect(document.documentElement.dir).toBe("ltr");
});
