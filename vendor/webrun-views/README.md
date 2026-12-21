# The views layer, pinned until its next release

`webrun-views-0.3.0-2108d19.tgz` and `webrun-views-react-0.5.0-2108d19.tgz` are
`@statewalker/webrun-views` and `@statewalker/webrun-views-react` packed from
[webrun-views](https://github.com/statewalker/webrun-views) at commit
`2108d191626942be9ea61070d2aa6c842df9afb7` (main, 2026-12-19). That commit carries these changes
not yet on npm (releases are postponed):

- statewalker/webrun-views#26: a write re-renders only the components bound to it, not the whole
  surface (statewalker/webrun-views#25), and `useTransfers` is exported;
- statewalker/webrun-views#27: declarative views write as the app with compare-and-set, and show
  a conflict instead of autosaving over an outside write (statewalker/statewalker-root#906);
- statewalker/webrun-views#30: only versioned changes make a submit stale;
- statewalker/webrun-views#31: `@a2ui/web_core` 0.15 → 0.18, still A2UI 1.0
  (statewalker/statewalker-root#923);
- statewalker/webrun-views#32: a size guard on the wire, a warning above 256 KiB a value and a
  refusal above the cap (statewalker/statewalker-root#907).

Their versions are still the last published ones (0.3.0, 0.5.0): the changesets that bump them
wait in webrun-views until releases resume, so the tarballs carry newer code under those numbers.
pnpm cannot install them from a git pin of the monorepo's subfolders: their `workspace:` and
`catalog:` dependencies resolve only in their own workspace, and they have no `dist/` until built.
`pnpm pack` writes both as npm ranges.

The packages take them through the catalog (`pnpm-workspace.yaml`,
`"@statewalker/webrun-views": ^0.3.0`, `"@statewalker/webrun-views-react": ^0.5.0`), and the root
`package.json`'s `pnpm.overrides` installs these tarballs in their place, as for
[statewalker-fsm's engine](../statewalker-fsm/README.md). Only private packages may depend on them
(`tests/vendor.test.ts`). Once the next versions are published, the catalog entries become their
npm ranges, and the overrides and this folder go.

To vendor another commit (it replaces both tarballs, the overrides and the commit above, then runs
`pnpm install`):

```sh
node scripts/vendor-webrun-views.mjs <full commit id of webrun-views>
```

It clones webrun-views at the commit, installs what the two packages need, builds them and packs
them (`pnpm pack`); nothing is published.
