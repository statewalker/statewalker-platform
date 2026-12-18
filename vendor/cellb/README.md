# CellB, pinned until its next release

`cellb-0.29.0-7ab9010.tgz` is `@statewalker/cellb` packed from
[cellb.dev](https://github.com/statewalker/cellb.dev) at commit
`7ab901042e9112ed3d9a6347189a830afb6ff46e` (main, 2026-12-18). That commit runs workerd's own
Workflows engine (`/workerd/workflows.js`, vendored unchanged) in place of CellD's
(cellb.dev#494, statewalker/statewalker-root#876), which the platform's CellB hosts need for
fragments' Workflows (statewalker/statewalker-root#879). Its version is not on npm (releases are
postponed), and pnpm cannot install it from a git pin of the monorepo's subfolder: its `catalog:`
dependencies resolve only in its own workspace, its exports point at `src/` until packed, and it
has no `dist/` until built. `pnpm pack` writes both as published.

The packages take it through the catalog (`pnpm-workspace.yaml`, catalog `platform`,
`"@statewalker/cellb": 0.29.0`), and the root `package.json`'s `pnpm.overrides` installs this
tarball in its place, as for [statewalker-fsm's engine](../statewalker-fsm/README.md). Only private
packages may depend on it (`tests/vendor.test.ts`). Once a version with the engine is published,
the catalog entry becomes the npm range, and the override and this folder go.

To vendor another commit (it replaces the tarball, the override and the commit above, then runs
`pnpm install`):

```sh
node scripts/vendor-cellb.mjs <full commit id of cellb.dev>
```

It clones cellb.dev at the commit, installs what the package needs, builds it and packs it
(`pnpm pack`); nothing is published.
