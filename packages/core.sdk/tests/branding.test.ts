// An application's brand is typed (statewalker/statewalker-root#915; ADR
// rtl-and-white-labelling, decision 5): a title and an accent, and optionally a logo, a favicon,
// shadcn tokens for light and dark, and fonts. The page applies it from `describe()`.

import { expectTypeOf, test } from "vitest";
import type { Application, Branding } from "../src/index.js";

test("an application's branding is a Branding", () => {
  expectTypeOf<NonNullable<Application["branding"]>>().toEqualTypeOf<Branding>();
  expectTypeOf<Branding["title"]>().toEqualTypeOf<string>();
});

test("a full brand type-checks; an untyped key or a missing accent does not", () => {
  const full: Branding = {
    title: "Acme",
    accent: "#0f766e",
    logo: { light: "assets/logo.svg", dark: "assets/logo-dark.svg" },
    favicon: "assets/favicon.svg",
    tokens: { light: { primary: "#0f766e" }, dark: { primary: "#5eead4" } },
    fonts: { sans: "Inter, sans-serif", mono: "JetBrains Mono, monospace", stylesheets: [] },
  };
  expectTypeOf(full).toExtend<Branding>();
  const onlyLogo: Branding = { title: "Acme", accent: "#000", logo: "assets/logo.svg" };
  expectTypeOf(onlyLogo).toExtend<Branding>();
  // @ts-expect-error an accent is required
  const noAccent: Branding = { title: "Acme" };
  // @ts-expect-error the brand is not a bag of strings any more
  const unknown: Branding = { title: "Acme", accent: "#000", colour: "red" };
  expectTypeOf([noAccent, unknown]).toBeArray();
});

test("a brand on a named style may leave the accent to it, and change its shapes", () => {
  const styled: Branding = { title: "Acme", style: "mono", shape: { control: "6px" } };
  expectTypeOf(styled).toExtend<Branding>();
  // @ts-expect-error not one of the styles
  const other: Branding = { title: "Acme", style: "gothic" };
  // @ts-expect-error not one of the shapes
  const shape: Branding = { title: "Acme", style: "mono", shape: { corner: "6px" } };
  expectTypeOf([other, shape]).toBeArray();
});

test("a brand may hide the runtime's id (statewalker/statewalker-root#917)", () => {
  expectTypeOf<Branding["runtimeBadge"]>().toEqualTypeOf<boolean | undefined>();
});
