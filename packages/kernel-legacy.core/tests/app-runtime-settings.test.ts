// Seam 1 (statewalker-root#734): a fragment's settings, l10n and extensions through its context.
// Each setting declares its scope in the fragment's `settings` extension (the schema property's
// `scope`, `app-runtime` by default). Precedence, strongest first: the project's
// `.project/settings.json` → the overlay → the profile → the application → its features → the
// default; a `profile`-scoped setting skips the project and the overlay.

import { describe, expect, it } from "vitest";
import { PREFS, prefsModule } from "./app-runtime-fixtures.js";
import { catalogFragment, createHarness, feature } from "./app-runtime-harness.js";

const APP = "org.example.app-prefs";
const FEATURE = "org.example.feature-prefs";
const key = (name: string) => `${PREFS}/${name}`;

const settingsPage = {
  point: "settings",
  data: {
    title: "Prefs",
    schema: {
      type: "object",
      properties: {
        everywhere: { type: "string", scope: "project", default: "default" },
        noProject: { type: "string", scope: "project", default: "default" },
        fromProfile: { type: "string", default: "default" },
        fromApplication: { type: "string", default: "default" },
        fromFeature: { type: "string", default: "default" },
        onlyDefault: { type: "string", default: "default" },
        theme: { type: "string", scope: "profile", default: "light" },
        accent: { type: "string", scope: "profile", default: "blue" },
      },
    },
  },
};

async function prefs() {
  const all = ["everywhere", "noProject", "fromProfile", "fromApplication", "fromFeature"];
  const upTo = (names: string[], value: string) =>
    Object.fromEntries(names.map((name) => [key(name), value]));
  return createHarness({
    catalog: {
      features: [
        feature({
          id: APP,
          brand: { name: "Prefs" },
          includes: [{ feature: FEATURE }],
          settings: { ...upTo(all.slice(0, 4), "application"), [key("accent")]: "app-accent" },
        }),
        feature({
          id: FEATURE,
          includes: [{ fragment: PREFS }],
          settings: upTo(all, "feature"),
        }),
      ],
      fragments: [
        catalogFragment(PREFS, {
          commands: [{ id: "prefs/get" }, { id: "prefs/l10n" }, { id: "prefs/extensions" }],
          extensions: [settingsPage, { point: "org.example.fragment-other/panels", data: 1 }],
        }),
      ],
    },
    application: { id: APP },
    overlay: {
      settings: {
        ...upTo(all.slice(0, 2), "overlay"),
        [key("theme")]: "overlay-theme",
        [key("accent")]: "overlay-accent",
      },
      l10n: { locale: "fr", fallback: "en" },
    },
    profile: { ...upTo(all.slice(0, 3), "profile"), [key("theme")]: "profile-theme" },
    files: {
      "/notes/.project/settings.json": JSON.stringify({
        [key("everywhere")]: "project",
        [key("theme")]: "project-theme",
        [key("accent")]: "project-accent",
      }),
    },
    modules: { [PREFS]: prefsModule },
  });
}

describe("seam 1: setting precedence and scopes", () => {
  it("takes the strongest level holding a value: project, overlay, profile, application, features, default", async () => {
    const session = await (await prefs()).runtime.attach();
    const get = (name: string) => session.call("prefs/get", { key: name, project: "notes" });
    expect(await get("everywhere")).toBe("project");
    expect(await get("noProject")).toBe("overlay");
    expect(await get("fromProfile")).toBe("profile");
    expect(await get("fromApplication")).toBe("application");
    expect(await get("fromFeature")).toBe("feature");
    expect(await get("onlyDefault")).toBe("default");
  });

  it("reads no project level when no project is named", async () => {
    const session = await (await prefs()).runtime.attach();
    expect(await session.call("prefs/get", { key: "everywhere" })).toBe("overlay");
  });

  it("a profile-scoped setting ignores the project and the overlay", async () => {
    const session = await (await prefs()).runtime.attach();
    const get = (name: string) => session.call("prefs/get", { key: name, project: "notes" });
    expect(await get("theme")).toBe("profile-theme");
    expect(await get("accent")).toBe("app-accent");
  });
});

describe("seam 1: l10n and extensions in the context", () => {
  it("gives the app runtime's locale", async () => {
    const session = await (await prefs()).runtime.attach();
    expect(await session.call("prefs/l10n")).toEqual({ locale: "fr", fallback: "en" });
  });

  it("lists the extensions every fragment contributes to a point, with their contributor", async () => {
    const session = await (await prefs()).runtime.attach();
    expect(
      await session.call("prefs/extensions", { point: "org.example.fragment-other/panels" }),
    ).toEqual([{ contributor: PREFS, point: "org.example.fragment-other/panels", data: 1 }]);
  });
});
