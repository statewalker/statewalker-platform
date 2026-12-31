# statewalker-platform — agent instructions

The StateWalker Platform: the core packages (`packages/`), the fragments
(`fragments/`) and the applications (`apps/`). Read [README.md](README.md) first: how to build,
test and lint, and the map of every module. [docs/modules.md](docs/modules.md) explains how the
modules fit; each module's own README holds its detail.

When statewalker-root's `CLAUDE.md` and `docs/` disagree with this file, they win.

## Every module has its README, its site page and, for an app, its demo

A pull request that adds a package, a fragment or an application, or that finishes migrating one
to the platform, ships with it:

- **its README** in the template of [docs/module-readme.md](docs/module-readme.md): the title, a
  first paragraph that says what the module is for and stands alone, then Provides, Requires, Use
  (with an example), Test and Layer. Run `pnpm run docs` to fill the generated parts (a fragment's
  commands, views, menus, keys, settings and adapters; an application's fragments and hosts;
  every module's layer), and commit what it writes. A package has an Architecture section too. A
  README describes the module as it is: no decision records (ADRs), tickets, pull requests or
  history. Long detail goes to a page of [docs/reference/](docs/reference/README.md);
- **its site page**: the site's Modules section ([site/](site)) renders every `README.md` of
  `packages/`, `fragments/` and `apps/` in place (`site.json` `sources`), so
  the README is the page and needs no entry of its own. Write it for a person reading the site:
  plain words, a real example, relative links that work on GitHub. `sw-site check site` builds
  the site and fails on a broken link;
- **for an application, its demo**: a page or a recording a reader can open, linked from its
  README, once the site can host it.

A pull request that changes what a module provides (a command, a view, a setting, a dependency)
runs `pnpm run docs` too. `tests/module-docs.test.ts` fails when a module has no README, misses or
reorders a section of the template, has no example under "Use", or holds a generated part that is
out of date. `tests/modules-doc.test.ts` fails when `docs/modules.md` does not name a module, and
`tests/architecture.test.ts` when the repository README's map is stale (`pnpm run map`).

## CI

- A new application or host run is an entry of `scripts/ci-hosts.mjs`; a new package's tests need
  none. `scripts/ci-jobs.mjs` shares them between CI's jobs.
- While you work, `pnpm run test:changed` tests the packages you changed only.
- The version pull request and Dependabot's are not tested until asked: before the merge gate, start
  the CI workflow on the branch (`workflow_dispatch` of `ci.yml`), up to date with `main`.
