---
"@statewalker/kernel-legacy.core": minor
---

An app runtime's runtime configuration and the feature resolver (statewalker/statewalker-root#733): `createAppRuntime` stores the document (JSON Schema `runtimeConfigurationSchemaV1`, `formatVersion: 1`) from an application or blank, with the application reference, the user's overlay (secrets only as `vault:` references) and the `resolved` section; `feature.jsonc` (`readFeatureManifest`) includes fragments and features at ranges, optionally, requires others and sets setting defaults; `resolveRuntime` flattens them, failing with a `RuntimeResolutionError` naming both paths. Breaking: the installed set leaves the user's profile. `KernelOptions.profile` (`KernelProfile`, `createMemoryProfile`) becomes `KernelOptions.records` (`KernelRecords`, `createMemoryRecords`), and `createRuntimeRecords(storage)` keeps them in the app runtime's `resolved` section.
