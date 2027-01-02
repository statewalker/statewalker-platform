# @statewalker/system.l10n

The interface language of an application and the texts in it: the user picks a language in the settings, and every fragment translates its menus, views and dialogs through the `L10n` adapter, from the message bundles that fragments and their language sidecars contribute.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.l10n/api` | workspace | any |  |
| `runtime/texts` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `system.l10n/locale` | `"en"` | Display language (choice, group `appearance`) |

**Requires**

`runtime/settings` (adapter)
<!-- provides:end -->

- The adapter `L10n` (`@statewalker/system.l10n/api`, per workspace): `locale()`, `locales()`, `translator(namespace)` (a `Translate` with `{name}` parameters, plural forms by `Intl.PluralRules`, numbers, dates and lists formatted for the language), `menus(items)`, `asset(namespace, file)`, `canonical(tag)`, `languageName(tag)`.
- The setting `system.l10n/locale` (group Appearance, a BCP 47 tag, each language named in itself), set in the User scope so the choice follows the user to each of their runtimes; and the constants `LOCALE_SETTING`, `DEFAULT_LOCALE` (`"en"`).
- No commands, views or client half. Switching from the menu (View › Appearance › Display Language…) is `system.workbench`'s.

A fragment's languages are its sidecar: the platform's fragments have one each, `<id>.l10n` in its own folder, with every language (`defineSidecar({ of, locales, assets })`, an asset of a language in `assets/<locale>/`); a single language can also ship alone as `<id>.l10n-<locale>` (`defineSidecar({ of, locale, messages })`), and wins over the multi-locale one. A fragment may also contribute bundles with `messages(locale, texts)`, or translate another's with `messages(locale, texts, namespace)`, which only fills what the owner and its sidecars leave. English is the inline text at each use.

An application may reword the chrome (the `system.*` fragments' texts) with `Application.messages` (`{ <locale>: { <system.* namespace>: { <key>: text } } }`): its texts win over every bundle of their locale. The vault's, consent, access, grant and permission texts are **protected** (core.sdk's `isProtectedKey`: a key with one of these words in a segment, such as `page.vault.unlockTitle`, `page.menu.lockVault` or `explorer.grant`): they are translated, never reworded. An application may not name one (`newCatalog` refuses it). In the default language, regional English included, only the fragment's own text counts: no sidecar or language pack changes one. The chrome derives the keys of contributions: `menus.<menu>.<command>`, `menus.<menu>.title`, `settings.<key>.title | .description | .choices.<value>`, `settingsGroups.<id>.title | .description`, `page.<…>`.

## Requires

- `@statewalker/core.sdk` (the fragment format, `adapterToken`).
- The runtime's `Settings`. It is the lowest fragment: it imports no other.

## Use

```ts
import { command, defineFragment, messages } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import { L10n } from "@statewalker/system.l10n/api";

const Count = declare("my.files").command("count", {
  title: "Count files",
  input: { count: s.integer({ minimum: 0 }) },
  output: s.string(),
});
const mine = defineFragment({
  id: "my.files",
  requires: [L10n],
  contributes: [
    messages("fr", { "files.one": "{count} fichier", "files.other": "{count} fichiers" }),
    command(Count, async (ctx, { count }) =>
      (await ctx.get(L10n).translator("my.files"))("files", "{count} files", { count })),
  ],
});
const app = await testApplication([l10n, mine], { settings: { "system.l10n/locale": "fr" } });
await app.run(Count, { count: 3 }); // "3 fichiers"
```

Every application includes it by listing `system.l10n` in `Application.fragments`. A fragment lists `L10n` in its `requires` and translates its texts with its own id as namespace.

## Test

`tests/l10n.test.ts` (Node): the fragment and its api; a sidecar's texts winning over a language pack's; an application's messages rewording a chrome text above sidecars, per language; a protected text translated but reworded neither by the application, a default-language sidecar (`en`, `en-US`) nor a pack. `tests/protected-texts.test.ts`: every vault and access text the page and the chrome's fragments ask for is protected; multi-locale and single-locale sidecars, the single-locale one winning; a regional sidecar's lowercase id still resolving for the region; assets in a language (a sidecar's file, else the fragment's own); a locale's chain from the most specific tag to its language. The repository's `tests/l10n-complete.test.ts` and `apps/notes/tests/sidecars.test.ts` check the bundles across fragments. `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Core fragments**, layer 5 of 7: the fragments every application runs: files, explorer, workbench, languages, S3, peers.

- Builds on: [`core.sdk`](../../packages/core.sdk).
- Used by: [`org.statewalker.assistant`](../org.statewalker.assistant), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.build-tests`](../org.statewalker.build-tests), [`org.statewalker.charts`](../org.statewalker.charts), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.collections`](../org.statewalker.collections), [`org.statewalker.compare`](../org.statewalker.compare), [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.doc-versions`](../org.statewalker.doc-versions), [`org.statewalker.document-tools`](../org.statewalker.document-tools), [`org.statewalker.drawing`](../org.statewalker.drawing), [`org.statewalker.extractions`](../org.statewalker.extractions), [`org.statewalker.file-sync`](../org.statewalker.file-sync), [`org.statewalker.floor-plan`](../org.statewalker.floor-plan), [`org.statewalker.folder-sync`](../org.statewalker.folder-sync), [`org.statewalker.fsm-process`](../org.statewalker.fsm-process), [`org.statewalker.geo-layers`](../org.statewalker.geo-layers), [`org.statewalker.git`](../org.statewalker.git), [`org.statewalker.hello`](../org.statewalker.hello), [`org.statewalker.image`](../org.statewalker.image), [`org.statewalker.image-tools`](../org.statewalker.image-tools), [`org.statewalker.map-archives`](../org.statewalker.map-archives), [`org.statewalker.maps`](../org.statewalker.maps), [`org.statewalker.markdown`](../org.statewalker.markdown), [`org.statewalker.matrix`](../org.statewalker.matrix), [`org.statewalker.mcp-servers`](../org.statewalker.mcp-servers), [`org.statewalker.notes`](../org.statewalker.notes), [`org.statewalker.notes-export`](../org.statewalker.notes-export), [`org.statewalker.ocr`](../org.statewalker.ocr), [`org.statewalker.office`](../org.statewalker.office), [`org.statewalker.pdf`](../org.statewalker.pdf), [`org.statewalker.pdf-tools`](../org.statewalker.pdf-tools), [`org.statewalker.peershare`](../org.statewalker.peershare), [`org.statewalker.portable-text`](../org.statewalker.portable-text), [`org.statewalker.preview`](../org.statewalker.preview), [`org.statewalker.reports`](../org.statewalker.reports), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.search`](../org.statewalker.search), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.sql-pages`](../org.statewalker.sql-pages), [`org.statewalker.sql-tables`](../org.statewalker.sql-tables), [`org.statewalker.summaries`](../org.statewalker.summaries), [`org.statewalker.svg`](../org.statewalker.svg), [`org.statewalker.tally`](../org.statewalker.tally), [`org.statewalker.todos`](../org.statewalker.todos), [`org.statewalker.transcripts`](../org.statewalker.transcripts), [`org.statewalker.translate`](../org.statewalker.translate), [`org.statewalker.typescript`](../org.statewalker.typescript), [`org.statewalker.web-pages`](../org.statewalker.web-pages), [`org.statewalker.wiki`](../org.statewalker.wiki), [`org.statewalker.workers`](../org.statewalker.workers), [`system.explorer`](../system.explorer), [`system.files`](../system.files), [`system.fragments`](../system.fragments), [`system.help`](../system.help), [`system.jobs`](../system.jobs), [`system.members`](../system.members), [`system.s3`](../system.s3), [`system.workbench`](../system.workbench), [`apps/assistant`](../../apps/assistant), [`apps/chat`](../../apps/chat), [`apps/code-studio`](../../apps/code-studio), [`apps/file-sync`](../../apps/file-sync), [`apps/files`](../../apps/files), [`apps/kitchen-sink`](../../apps/kitchen-sink), [`apps/notes`](../../apps/notes), [`apps/peershare`](../../apps/peershare), [`apps/processes`](../../apps/processes), [`apps/research`](../../apps/research), [`apps/sandbox`](../../apps/sandbox), [`apps/template`](../../apps/template).
<!-- layer:end -->
