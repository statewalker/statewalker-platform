# The module README template

Every package, fragment and application in this repository has a `README.md` with the same parts.
A person reads it on GitHub or on the site's Modules page, which renders it as it is; an agent reads it to use the
module. `tests/module-docs.test.ts` fails when a module has no README, when a part is missing or out of
order, when "Use" has no example, or when a generated part is out of date.

## The parts

````md
# @statewalker/fragment.tally

A counter with a view: the count lives in the fragment's own instance, and the view shows it
with +1 and Reset buttons. The assistant application uses it as a small example of a fragment
that keeps state.

## Provides

<!-- provides:begin (pnpm run docs) -->
<!-- provides:end -->

- What the generated list cannot say: what each command does, what the view shows, who may run what.

## Requires

- The tokens and packages it needs, and why.

## Use

```ts
const app = await testApplication([l10n, tally]);
await app.run(Increment); // { count: 1 }
```

## Test

- What its tests show, file by file, and on which hosts they run.

## Layer

<!-- layer:begin (pnpm run docs) -->
<!-- layer:end -->
````

- **Title.** The package's name: `# @statewalker/core.kernel`, `# @statewalker/fragment.git`,
  `# @statewalker/system.files`. An application's title is its name (`# Chat`).
- **The first paragraph** says what the module is for, in plain words, and stands alone: the site
  shows it as the page's description, and an index lists it. Say what someone gets from the module
  before you say how it works. Leave out ticket numbers, history, and words like "powerful" or
  "seamless". Ticket references belong in the sections below, where they explain a decision.
- **Provides** lists what the module gives: entry points and their exports for a package;
  commands, views, menu items and keys, settings, adapters and halves for a fragment; fragments,
  layout and hosts for an application. A fragment's and an application's lists are generated
  between the `provides` markers. Below the markers, write what the list cannot show: what the
  commands do, who may run them, and what callers see.
- **Requires** names what it needs: tokens other fragments provide, packages, and the host or
  browser features it relies on.
- **Use** shows a short example in a code block: real code that works against `main`, usually
  taken from the module's own tests. For a fragment this is a test application that runs one of
  its commands. For an application, it is the commands that build and run it.
- **Test** says what the tests show, not just which files exist: the behaviour each test checks,
  and the hosts it runs on (Node, workerd, the browser).
- **Layer** is generated: the module's layer and the modules it builds on and that use it, read
  from the `package.json` dependencies.

A module may add sections after the template's own, such as "Layout", "Its views" or "What will
surprise you". The template's sections must keep their order.

A fragment's default translation sidecar (`<id>.l10n`) has no README of its own: it is the
`./l10n` entry of its fragment's package, `src/l10n/`. A sidecar package for one more language
(`<id>.l10n-<locale>`) has a shorter README: its title and one line naming the fragment and its
language.

## The layers

From the bottom up:

1. **Model**: `core.kernel`. The fragment format, the registry, the workspace, and the contracts
   of rights. No host and no UI.
2. **Runtime**: `core.app-runtime`. The app runtime's cells (Durable Objects), their RPC, the
   view hub, tokens and the authorizer (`./access`), and the one HTTP entry of every host
   (`./edge`: the JSON API, WebSockets, MCP).
3. **Edge**: `core.edge-peers`. The edge across a peer mesh: HTTPeers.
4. **Hosts**: `core.host.node`, `core.host.workerd`, `core.host.browser`. Where the runtime runs:
   in a Node process, on workerd, on Cloudflare and CellB, and in the browser.
5. **Page**: `core.page.browser`, `core.ui.view-shadcn`, `core.workbench.view-shadcn`. The page's
   runtime and the React renderer that draws view objects.
6. **Core fragments**: `system.*`. The fragments every application runs: files, explorer,
   workbench, languages, S3 and peers.
7. **Feature fragments**: `org.statewalker.*`. What an application is made of: editors, viewers,
   git, search, agents and builders.
8. **Applications**: `apps/*`. Each is a configuration of fragments, with its hosts, its page and
   its tests.

Beside the layers, **tooling** (`devkit.*`) builds and runs applications and is never loaded by
one. A module builds only on modules in its own layer or below it, and a fragment reaches another
fragment only through that fragment's `api.ts` (`tests/apps.test.ts`).

## The generated parts

`pnpm run docs` (`scripts/module-docs.ts`) writes what sits between the markers:

- `provides` for a fragment is read from its definition without running it: commands (title,
  access, exposures, HTTP route), view types, menu items and their keys, adapters and resource
  views, settings with their defaults and dialog entries, default path rules, its server half's
  methods and host bindings, its client half's components, its assets and the tokens it requires.
- `provides` for an application comes from its `application.ts` (fragments, features, initial
  layout, setting defaults) and from its `src/hosts/entry-<host>.ts` files.
- `layer` for every module lists its layer, what it builds on and what uses it.

Do not edit between the markers: run `pnpm run docs` after changing a fragment, an application
or a dependency, and commit what it writes. `pnpm run docs -- --print <module folder>` prints a
module's parts without writing anything.
