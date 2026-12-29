# Provenance

`src/vendor/` is cellb.dev's Astro builder, which is private and not on npm. It is vendored here for
`org.statewalker.build-astro` (statewalker/statewalker-root#859). It comes from
`statewalker/cellb.dev` at commit `a857c53` (2026-12-17), MIT License, Copyright (c) 2026 Mikhail
Kotelnikov:

- `astro-builder/` is `packages/astro-builder/src/` (`@statewalker/cellb-astro-builder`):
  `astro-modules.ts`, `astro-plugin.ts`, `build.ts`, `client-directives.ts`, `client-split.ts`,
  `compiler.ts`, `image-size.ts`, `integrations.ts`, `node-shims.ts`, `paths-plugin.ts`,
  `project.ts`, `routes.ts`, `trace.ts`, `traced-packages.ts`, `vite-adapter.ts`, and the Worker
  Loader path (statewalker-platform#413): `loader.ts`, `loaded-builder.ts`.
- `platform-core/` holds the two modules of `packages/platform-core/src/`
  (`@statewalker/cellb-platform-core`) that the builder imports: `util.ts` and `peers.ts`.

The edits are these:

1. The imports of `@statewalker/cellb-platform-core/util` and `/peers` point at `../platform-core/`.
2. Biome formats the files like the rest of this repository.
3. `napi-rs.d.ts` declares the types of `@napi-rs/wasm-runtime`'s runtime entry, which ships none;
   `loaded-modules.d.ts` declares the loaded Worker's `*.wasm` modules (cellb.dev's
   `platform-core/src/types.d.ts` does).
4. The fragment's `tsconfig.json` turns `noUncheckedIndexedAccess` off: the vendored code was
   written without it.
5. `loader.ts` imports the builder Worker's source from `../../generated/loaded-builder.js`, which
   `scripts/build-loaded-builder.mjs` writes (cellb.dev's `virtual:astro-builder-source`, from its
   `packages/platform/scripts/build.mjs`).
6. `loaded-builder.ts` runs its builds one at a time (they set the realm's globals, and Workers
   loaded with the same code are one Worker), and takes packages from the project's
   `node_modules` first, then the npm registry, or from `node_modules` only (`loader.ts`'s `npm`
   option).
7. The loaded Worker has no network (statewalker-platform#419): `loader.ts` loads it with
   `globalOutbound: null` and calls its entrypoint's `build(request, registry)`, a method in place
   of `fetch`, `registry` being the function of `../registry.ts` that reads the npm registry (null
   without `npm`). `loaded-builder.ts` is that `WorkerEntrypoint`, and gets its packages through
   `registry`. `loaded-modules.d.ts` declares the part of `cloudflare:workers` it uses.

Behaviour is otherwise unchanged. To update, copy the same files from a newer commit of cellb.dev and apply
the edits again.
