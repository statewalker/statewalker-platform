# @statewalker/system.l10n

The l10n core fragment (id `system.l10n`): the runtime's language (the `system.l10n/locale` setting), the `L10n` adapter that translates a fragment's keys through the message bundles its fragments and sidecars contribute, and an asset's file in a language.

## Provides

- The adapter `L10n` (`system.l10n/api`, per workspace): `locale()`, `locales()`, `translator(namespace)` (a `Translate` with `{name}` parameters, plural forms by `Intl.PluralRules`, numbers, dates and lists formatted for the language), `menus(items)`, `asset(namespace, file)`, `canonical(tag)`, `languageName(tag)`.
- The setting `system.l10n/locale` (group Appearance, a BCP 47 tag, each language named in itself), and the constants `LOCALE_SETTING`, `DEFAULT_LOCALE` (`"en"`).
- No commands, views or client half. Switching from the menu (View › Display Language…) is `system.workbench`'s.

A fragment's languages are its sidecar: the platform's fragments have one each, `<id>.l10n` in its own folder, with every language (`defineSidecar({ of, locales, assets })`, an asset of a language in `assets/<locale>/`); a single language can also ship alone as `<id>.l10n-<locale>` (`defineSidecar({ of, locale, messages })`), and wins over the multi-locale one. A fragment may also contribute bundles with `messages(locale, texts)`, or translate another's with `messages(locale, texts, namespace)`, which only fills what the owner and its sidecars leave. English is the inline text at each use. The chrome derives the keys of contributions: `menus.<menu>.<command>`, `menus.<menu>.title`, `settings.<key>.title | .description | .choices.<value>`, `settingsGroups.<id>.title | .description`, `page.<…>`.

## Requires

- `@statewalker/core.kernel` (the fragment format, `adapterToken`).
- The token `Settings` (the runtime's settings). It is the lowest fragment: it imports no other.

## Use

```ts
import { L10n } from "@statewalker/system.l10n/api";

const t = await workspace.require(L10n).translator(ID);
t("items.count", "{count} items", { count: 3 });
```

A fragment lists `L10n` in its `requires` and translates its texts with its own id as namespace.

## Test

`tests/l10n.test.ts`: the fragment and its api, sidecars (multi-locale, regional), assets in a language (a single-locale sidecar's, a multi-locale sidecar's per locale), locales. The repository's `tests/l10n-complete.test.ts` and apps/notes' `tests/sidecars.test.ts` check the bundles across fragments. `pnpm test`.
