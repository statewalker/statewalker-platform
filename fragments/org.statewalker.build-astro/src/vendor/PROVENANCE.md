# Provenance

`src/vendor/` is cellb.dev's Astro builder, which is private and not on npm. It is vendored here for
`org.statewalker.build-astro` (statewalker/statewalker-root#859). It comes from
`statewalker/cellb.dev` at commit `a857c53` (2026-12-17), MIT License, Copyright (c) 2026 Mikhail
Kotelnikov:

- `astro-builder/` is `packages/astro-builder/src/` (`@statewalker/cellb-astro-builder`):
  `astro-modules.ts`, `astro-plugin.ts`, `build.ts`, `client-directives.ts`, `client-split.ts`,
  `compiler.ts`, `image-size.ts`, `integrations.ts`, `node-shims.ts`, `paths-plugin.ts`,
  `project.ts`, `routes.ts`, `trace.ts`, `traced-packages.ts`, `vite-adapter.ts`.
  - `loader.ts` and `loaded-builder.ts` are left out. They are the Worker Loader path, which the
    platform's hosts do not give.
- `platform-core/` holds the two modules of `packages/platform-core/src/`
  (`@statewalker/cellb-platform-core`) that the builder imports: `util.ts` and `peers.ts`.

The edits are these:

1. The imports of `@statewalker/cellb-platform-core/util` and `/peers` point at `../platform-core/`.
2. Biome formats the files like the rest of this repository.
3. `napi-rs.d.ts` declares the types of `@napi-rs/wasm-runtime`'s runtime entry, which ships none.
4. The fragment's `tsconfig.json` turns `noUncheckedIndexedAccess` off: the vendored code was
   written without it.

Behaviour is unchanged. To update, copy the same files from a newer commit of cellb.dev and apply
the edits again.
