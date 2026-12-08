// The Appearance category of the settings window (system.settings' `settings-categories` point):
// the colour mode (light, dark, or the system's), the brand and the theme, chosen live.
import { type ComponentType, useEffect, useState } from "react";
import type { Appearance, AppearanceState, ModePreference } from "../src/index.js";

/** What system.settings gives a category's view (its `SettingsCategoryProps`). */
export interface AppearanceSettingsProps {
  readonly search: string;
  /** system.appearance's texts in the interface language. */
  readonly text: (key: string, fallback: string) => string;
}

const MODES: readonly { readonly mode: ModePreference; readonly title: string }[] = [
  { mode: "light", title: "Light" },
  { mode: "dark", title: "Dark" },
  { mode: "system", title: "System" },
];

const choice =
  "rounded-md border px-3 py-1.5 text-sm hover:bg-accent data-[selected]:border-primary data-[selected]:bg-primary data-[selected]:text-primary-foreground";
const select = "h-8 w-64 rounded-md border border-input bg-background px-2 text-sm text-foreground";

/**
 * The colour mode as three choices, then the brand and the theme as selects (each shown when
 * there is something to choose).
 */
export function AppearanceSettings({
  appearance,
  text,
}: AppearanceSettingsProps & { appearance: Appearance }) {
  const [state, setState] = useState<AppearanceState>(() => appearance.state());
  useEffect(() => appearance.observe((next) => setState({ ...next })), [appearance]);
  return (
    <div data-testid="appearance-settings" className="flex flex-col gap-5">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-sm font-medium">
          {text("settings.mode.title", "Color theme")}
        </legend>
        <div className="flex gap-2" role="radiogroup">
          {MODES.map(({ mode, title }) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented control of buttons.
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={state.mode === mode}
              data-selected={state.mode === mode || undefined}
              data-mode={mode}
              className={choice}
              onClick={() => appearance.setMode(mode)}
            >
              {text(`settings.mode.${mode}`, title)}
            </button>
          ))}
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          {text(
            "settings.mode.description",
            "Light or dark, or as the system prefers (prefers-color-scheme).",
          )}
        </p>
      </fieldset>
      {state.brands.length > 1 && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">{text("settings.brand.title", "Brand")}</span>
          <select
            className={select}
            value={state.brand?.id ?? ""}
            onChange={(event) => appearance.selectBrand(event.target.value)}
          >
            {state.brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {state.themes.length > 0 && (
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">{text("settings.theme.title", "Theme")}</span>
          <select
            className={select}
            value={state.theme?.id ?? ""}
            onChange={(event) => appearance.selectTheme(event.target.value || undefined)}
          >
            <option value="">{text("settings.theme.none", "None")}</option>
            {state.themes.map((theme) => (
              <option key={theme.id} value={theme.id}>
                {theme.title}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/**
 * system.appearance's client module, bound to the model: what its references resolve to in the
 * host (the Appearance category's view, `AppearanceSettings`).
 */
export function appearanceSettingsModule(appearance: Appearance): Record<string, unknown> {
  const View: ComponentType<AppearanceSettingsProps> = (props) => (
    <AppearanceSettings {...props} appearance={appearance} />
  );
  return { AppearanceSettings: View };
}
