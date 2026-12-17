# fragments

**The platform model's fragments** are the packages `system.<name>` (shipped with the platform: `system.l10n`, `system.workbench`, `system.files`, `system.explorer`, `system.s3`) and `org.statewalker.<name>` (published as `@statewalker/fragment.<name>`), each with its translation sidecars `<id>.l10n-<locale>`. Each follows one layout (`src/index.ts` the fragment, `src/api.ts` its `ID` and tokens, `src/<role>.ts`, a React client half in `client/`, `tests/`) and has a README in one template; the root README's map lists them, and `tests/architecture.test.ts` checks them (statewalker/statewalker-root#836).

The old line's twelve core fragments (the old `system.*` with a `fragment.jsonc`, and `system-legacy.*`) are deleted (statewalker/statewalker-root#760); `tests/retired.test.ts` keeps their folders gone and their names unused.
