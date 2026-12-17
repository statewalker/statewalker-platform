# statewalker-fsm's engine, pinned until its first release

`fsm.process-0.0.0-cbb5e06.tgz` is `@statewalker/fsm.process` packed from
[statewalker-fsm](https://github.com/statewalker/statewalker-fsm) at commit
`cbb5e062e8abc46df5008be7f8e98d267af333fd` (main, 2026-12-17). Its first version is not on npm
(releases are postponed, statewalker/statewalker-root#669), and pnpm cannot install it from a git
pin of the monorepo's subfolder: its `workspace:` and `catalog:` dependencies resolve only in its
own workspace, and it has no `dist/` until built. `pnpm pack` writes both as npm ranges.

The private fragment `@statewalker/fragment.fsm-process` takes it through the catalog
(`pnpm-workspace.yaml`, `"@statewalker/fsm.process": 0.0.0`), and the root `package.json`'s
`pnpm.overrides` installs this tarball in its place (a catalog entry cannot be a `file:`, and the
dependency convention keeps `file:` out of the packages). Only private packages may depend on it
(`tests/vendor.test.ts` checks that no published package does). Once 0.1.0 is published, the
catalog entry becomes the npm range, and the override and this folder go.

The package keeps the name it has on statewalker-fsm's main, `@statewalker/fsm.process`: the
rename to `fsm-process.core` is only on statewalker-fsm's branch `393-rename-fsm-process`, still to
land.

To vendor another commit (it replaces the tarball, the override and the commit above, then runs
`pnpm install`):

```sh
node scripts/vendor-fsm-engine.mjs <full commit id of statewalker-fsm>
```

It clones statewalker-fsm at the commit, installs what fsm.process needs, builds it (`tsdown`) and
packs it (`pnpm pack`); nothing is published.
