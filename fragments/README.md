# fragments

A fragment is one feature of an application: a package with its commands, its views and its data. An application is a list of them.

- `system.<name>` are the fragments the platform ships: `system.l10n`, `system.workbench`, `system.files`, `system.explorer`, `system.s3` and others.
- `org.statewalker.<name>` are our other fragments, published as `@statewalker/fragment.<name>`.

They all have the same layout:

| Path | Holds |
| --- | --- |
| `src/index.ts` | the fragment |
| `src/api.ts` | its `ID` and tokens, for other fragments |
| `src/<role>.ts` | its code, by role |
| `src/l10n/` | its translations, the package's `./l10n` entry |
| `client/` | its React components, if any |
| `tests/` | its tests |

Each has a README with the same parts. To write your own, start with [Build a fragment](../site/content/build-a-fragment.md).
