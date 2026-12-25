# statewalker-fsm's engine, pinned until its first release

`fsm.process-0.0.0-20a95c6.tgz` is `@statewalker/fsm.process` packed from
[statewalker-fsm](https://github.com/statewalker/statewalker-fsm) at commit
`20a95c6b5f36d89de3fdb4108905cd1b4eee842a` (main, 2026-12-19). Its first version is not on npm
(releases are postponed, statewalker/statewalker-root#669), and pnpm cannot install it from a git
pin of the monorepo's subfolder: its `workspace:` and `catalog:` dependencies resolve only in its
own workspace, and it has no `dist/` until built. `pnpm pack` writes both as npm ranges.

The private fragment `@statewalker/fragment.fsm-process` takes it through the catalog
(`pnpm-workspace.yaml`, `"@statewalker/fsm.process": 0.0.0`), and the root `package.json`'s
`pnpm.overrides` installs this tarball in its place (a catalog entry cannot be a `file:`, and the
dependency convention keeps `file:` out of the packages). Only private packages may depend on it
(`tests/vendor.test.ts` checks that no published package does). Once 0.1.0 is published, the
catalog entry becomes the npm range, and the override and this folder go.

The tarball asks for webrun-views `^0.3.0`. A second override gives it the platform's `^0.4.0`, so
one copy of the views layer runs; it goes with the tarball.

The package keeps the name it has on statewalker-fsm's main, `@statewalker/fsm.process`: the
rename to `fsm-process.core` is only on statewalker-fsm's branch `393-rename-fsm-process`, still to
land.

To vendor another commit (it replaces the tarball, the override and the commit above, then runs
`pnpm install`):

```sh
node scripts/vendor.mjs @statewalker/fsm.process <full commit id of statewalker-fsm>
```

It clones statewalker-fsm at the commit, installs what fsm.process needs, builds it (`tsdown`) and
packs it (`pnpm pack`); nothing is published.
