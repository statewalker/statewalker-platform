# platform.statewalker.com

The StateWalker Platform's site, at **https://platform.statewalker.com**: `@statewalker/platform-site`,
built by the statewalker site kit, [`@statewalker/site-astro`](https://www.npmjs.com/package/@statewalker/site-astro)
(`sw-site`: Astro and Starlight with Observable cells), the same way as cellb.dev and
vcs.statewalker.com. `site.json` says what the site holds (the sidebar, the repository's Markdown
it renders as pages, the generators); `content/` holds the pages written for the site, `design/`
its look, `lib/` its own code. The site is planned in statewalker/statewalker-root#887 (the map)
and #889 (this skeleton).

```sh
pnpm install                                                # at the repository root
pnpm --filter "@statewalker/template.app^..." run build    # what the pages' cells run (and each core package, see below)
pnpm exec tsc -p site                                       # the site's own modules, against those packages' types
$SW_SITE dev site                                           # serve with live reload
$SW_SITE check site                                         # build, then open every page in Chromium
```

`SW_SITE` is the kit's command. Until a release of `@statewalker/site-astro` carries `llms.txt`
(releases are postponed), the site runs the kit from statewalker-knowledge's main, built from
source at the commit `.github/workflows/site.yml` names in `kit-ref`, the same way CI does:

```sh
git clone https://github.com/statewalker/statewalker-knowledge ../statewalker-knowledge
git -C ../statewalker-knowledge checkout 81c78cc672ff3fd0697b24eeddd84338a42e246a
(cd ../statewalker-knowledge && pnpm install --frozen-lockfile \
  && pnpm --filter "@statewalker/site-astro..." run build)
SW_SITE="node ../statewalker-knowledge/packages/site-astro/dist/cli.mjs"
```

The kit is built in its own workspace, so its `catalog:` and `workspace:` dependencies resolve
there and nothing is vendored here. Once a release has it, `SW_SITE` is
`npx -p @statewalker/site-astro@<version> sw-site` and the workflow's `kit-ref` goes back to
`site-astro-version`.

The site is not a workspace package: the kit installs `site/package.json` (the fonts) itself
when `site/node_modules` is missing. `check` builds into `site/dist/`, opens every page in
Chromium and fails on a cell error, a console error, a broken link or `#anchor`, an
accessibility finding (axe, light and dark), a page wider than a phone, or a missing or broken
`llms.txt` or `llms-full.txt`. Chromium comes from
Playwright: `npx playwright install chromium` once per machine.

## What is where

```
site.json              title, sidebar, `files` and `sources` (the repository's Markdown), generators
content/index.md       home (a landing page: the hero comes from its front matter)
content/*.md           Why, Architecture, Runs everywhere, Elements (the concept pages, statewalker-root#892),
                       Compared, Build a fragment, Demos
design/                the site's look, a Starlight plugin over the kit's base design (below)
lib/modules.ts         the Modules sidebar, read from the repository's folders
lib/api.ts             the core packages' API reference
lib/two-fragments.ts   two fragments and the kernel's model alone (the Elements page runs it)
lib/tab-host.ts        the template application's app runtime in the tab (Why, Architecture, Runs everywhere)
lib/assert.ts          `node:assert/strict` for the tab, so the template's scenario runs unchanged
tsconfig.json          tsc over lib/: the samples the pages run compile against main
```

### Live examples: the platform in the reader's tab

The concept pages run the platform's own code in the page. `lib/tab-host.ts` wires the three
Durable Object classes of `core.app-runtime` and the edge of `core.edge` over the template
application's catalog, the way `core.host.node`'s `localHost` does, with one stand-in: storage is
a Map answering the cells' key-value table, so the page needs no WebAssembly. The Why page greets
through the Hello view, the JSON API and MCP; Architecture lists the objects awake around a sleep;
Runs everywhere runs `apps/template/scripts/scenario.ts`, the scenario CI runs on six hosts,
unchanged; Elements assembles `lib/two-fragments.ts` with the kernel alone. `sw-site check` fails
a page whose cell throws, so these are checked on every pull request.

The site is not a workspace package, so its cells reach the platform's packages through
`site.json` `aliases` (each package's built `dist/`, so every module is loaded once), and
`tsconfig.json` `paths` gives tsc the same modules' types. Add a package to both when a cell
needs it, and build it before `dev` or `check`. A page shows a sample only as a whole file
(`src="…"`): a file of the repository, which its package's typecheck covers, or a module of
`lib/`, which `tsc -p site` covers; the workflow's `setup` runs both.

### Modules: the READMEs, rendered in place

The Modules section is the repository's own Markdown, never copied into the site, so a README and
its page never drift:

| Page | From |
| --- | --- |
| `/modules/` | `docs/modules.md` |
| `/modules/core/<folder>/` | `packages/<folder>/README.md`, `packages-react/<folder>/README.md` |
| `/modules/fragments/` and `/modules/fragments/<folder>/` | `fragments/README.md`, `fragments/<folder>/README.md` (translation sidecars too) |
| `/modules/apps/` and `/modules/apps/<folder>/` | `apps/README.md`, `apps/<folder>/README.md` |

A new package, fragment or application gets its page and its sidebar entry without an edit here:
`sources` renders every `*/README.md` of those folders, and `lib/modules.ts` lists them. Relative
links between rendered files go to their pages; links to anything else go to GitHub.

### The API reference

`lib/api.ts` writes `/api/<package>/`: each core package's README, then one page per exported
class, interface, type, function and variable, read by TypeDoc from the package's `exports`. It
is the kit's `apiReference()` with one change. TypeDoc maps `exports` (which point at `dist/`)
back to the sources through a tsconfig's `rootDir` and `outDir`, which the platform's packages do
not set, since they type-check `src/` and `tests/` together. So the generator gives each package
a tsconfig of its own, in a temporary folder: the package's, narrowed to `src/`. TypeDoc reads the
types `pnpm run build` wrote, so build the core packages before `dev` or `check`, and again after
changing one; the workflow's `setup` does that.

## For agents: llms.txt

Every build writes `/llms.txt` and `/llms-full.txt` ([llmstxt.org](https://llmstxt.org)), so an
agent reads the site without its HTML. `llms.txt` is the site's description, then one link per
page in the sidebar's order, each with the page's summary: a concept page's `agentSummary` front
matter (short and factual, in the glossary's terms: what an agent needs from the page without
opening it), else its `description`. Then the "Agents" section `site.json` `llms` adds: the agent
skills in `.claude/skills/`, the commands reference (`CommandToken`, every fragment's Provides) and
the A2UI view reference. `llms-full.txt` holds every page's Markdown. A module page is its README,
which has no front matter: once the kit takes a page's first paragraph as its summary (proposed
for statewalker/statewalker-root#896), its lead is its summary, which the README template asks
for anyway. `sw-site check` fails when either file is missing or a link in `llms.txt` is broken.

## Design

`design/index.ts` is a Starlight plugin: the kit's `baseDesign` (Tailwind v4, the shadcn/ui
token contract, the light and dark themes) with this site's tokens (`design/tokens.css`: an
indigo, hue about 265, with a teal secondary), Inter and JetBrains Mono, dark code blocks, the
platform's mark and a top bar with the main links (`components/SiteTitle.astro`), a grid hero
with a gradient headline (`components/Hero.astro`) and a footer in columns
(`components/Footer.astro`), on the frame of vcs.statewalker.com's design. The words the chrome
shows are in `design/config.ts`. `design/theme.css` holds the component styles and the classes
the content's HTML uses (`swp-cards`, `swp-card`, `swp-eyebrow`, `swp-layers`). The design reads
no content. Edit `:root` and `.dark` in `tokens.css` to re-skin.

## Writing

The site is for people: plain, concrete prose that shows before it explains, a small real
example or a live demo rather than an abstract diagram, short paragraphs, the glossary's terms
(statewalker-root `GLOSSARY.md` and the platform's ADRs). Show the code that exists: a static
fence with `src="<path in the repository>"` shows that file, and a missing file fails the build.
The pages describe `main`; install instructions wait for the first release.

## Publishing

`.github/workflows/site.yml` calls statewalker/statewalker-ci's reusable `site.yml`. Every pull
request that touches the site, or the READMEs and sources it renders, is built and checked, with
a preview at `pr-<n>-platform.httpeers.net`; `main` is published to the httpeers static-site host
under `platform.statewalker.com`, with the `site-publish` environment's `SITES_S3_*` key. That
key must be allowed to write the `platform.statewalker.com/` prefix of the `sites` bucket, and
nothing else; the name needs a DNS record and a Caddy block on the httpeers server, as
vcs.statewalker.com's do. Both are the human's steps (statewalker/statewalker-root#890). Until
the key is set, the publish job warns and skips; the build and its checks still run.
