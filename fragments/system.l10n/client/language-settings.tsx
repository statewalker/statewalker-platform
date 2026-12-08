// The Language category of the settings window (system.settings' `settings-categories` point):
// the interface language, chosen among every locale bundles exist in, switched live.
import { type ComponentType, useEffect, useState } from "react";
import type { L10n, L10nState } from "../src/index.js";
import { localeName } from "./language-picker.js";

/** What system.settings gives a category's view (its `SettingsCategoryProps`). */
export interface LanguageSettingsProps {
  readonly search: string;
  /** system.l10n's texts in the interface language. */
  readonly text: (key: string, fallback: string) => string;
}

/**
 * Every locale as a choice, named in its own language and, beside it, in the interface
 * language (`Intl.DisplayNames`); picking one switches the language.
 */
export function LanguageSettings({ l10n, text }: LanguageSettingsProps & { l10n: L10n }) {
  const [state, setState] = useState<L10nState>(() => l10n.state());
  useEffect(() => l10n.observe(() => setState({ ...l10n.state() })), [l10n]);
  const current = state.locale.toLowerCase();
  const selected =
    state.locales.find((l) => l.toLowerCase() === current) ??
    state.locales.find((l) => current.startsWith(`${l.toLowerCase()}-`));
  const inInterface = (locale: string) => {
    try {
      return new Intl.DisplayNames([state.locale], { type: "language" }).of(locale) ?? locale;
    } catch {
      return locale;
    }
  };
  return (
    <div data-testid="language-settings" className="flex flex-col gap-2">
      <p className="m-0 text-sm font-medium">
        {text("settings.language.title", "Display language")}
      </p>
      <div
        className="flex flex-col gap-1"
        role="radiogroup"
        aria-label={text("settings.language.title", "Display language")}
      >
        {state.locales.map((locale) => (
          // biome-ignore lint/a11y/useSemanticElements: a list of choices as buttons.
          <button
            key={locale}
            type="button"
            role="radio"
            lang={locale}
            aria-checked={locale === selected}
            data-locale={locale}
            data-selected={locale === selected || undefined}
            onClick={() => l10n.setLocale(locale)}
            className="flex w-80 items-center justify-between rounded-md border px-3 py-1.5 text-left text-sm hover:bg-accent data-[selected]:border-primary data-[selected]:bg-accent"
          >
            <span>{localeName(locale)}</span>
            <span className="text-xs text-muted-foreground">
              {inInterface(locale)} · {locale}
            </span>
          </button>
        ))}
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        {text(
          "settings.language.description",
          "Menus, views, commands and settings switch at once; nothing reloads.",
        )}
      </p>
    </div>
  );
}

/**
 * system.l10n's client module, bound to the model: what its references resolve to in the host
 * (the Language category's view, `LanguageSettings`).
 */
export function l10nSettingsModule(l10n: L10n): Record<string, unknown> {
  const View: ComponentType<LanguageSettingsProps> = (props) => (
    <LanguageSettings {...props} l10n={l10n} />
  );
  return { LanguageSettings: View };
}
