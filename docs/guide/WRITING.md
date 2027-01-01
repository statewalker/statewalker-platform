# Writing a page of the fragment guide

Rules for whoever writes a page of the fragment guide (`docs/guide/`), human or agent. The
guide's outline is [README.md](README.md); its look and names are [legend.md](legend.md). Read
both first. This file is not a page of the site.

## The page's file

- `docs/guide/<NN>-<topic>.md`, `NN` from the outline (`01-architecture.md`,
  `02-server-part.md`, `03-adapters.md`, `04-commands.md`, `05-views-and-a2ui.md`,
  `06-client-components.md`, `07-runtime-and-server-rpc.md`, `08-loading-and-catalogs.md`,
  `09-testing-and-demos.md`, `10-for-agents.md`, `11-look-and-brand.md`,
  `12-one-application.md`).
- It starts with front matter: `description`, one sentence a search result can show. The page's
  title is its `#` heading: a `title` in the front matter would show it twice.
- Add it to the site: one entry in `site/site.json`, both under `files` (`"docs/guide/<file>":
  "guide/<NN>-<topic>"`) and in the nav group **Fragment guide**, in outline order, after
  *Legend*:

  ```json
  { "page": "guide/02-server-part", "label": "The server part" }
  ```

- Links between guide pages are relative Markdown links to the `.md` files (`[adapters](03-adapters.md)`),
  so they work on GitHub and the site rewrites them. Link only to pages that exist; name a page
  that is not written yet in plain words. Link code as a path in backticks, or as a relative link
  to a file the site renders (a module's `README.md`).

## The page's template

Every page has these parts, in this order. A section of the page that describes one interface
repeats the inner four (diagram, explanation, code, reference).

1. **Purpose.** One paragraph under the title that says what the part is for, where it runs, and
   what the reader can do after the page. It stands alone.
2. **The diagram.** The page's main L2 diagram, right after the purpose, with alt text that says
   what it shows in a sentence or two.
3. **The explanation.** Prose, in short sections, each starting with its status marker
   (`Status: today` or `planned`: "Status markers" below). Show the
   example before the rule.
4. **Code.** Snippets copied from real files, each introduced by its path:

   ````md
   From `fragments/org.statewalker.hello/src/server.ts`:

   ```ts
   const methods = { greetings, greet, greetLater, greetingJob } satisfies ServerOf<GreeterApi>;
   ```
   ````

   Cut, never rewrite: a snippet may leave lines out (mark the gap with `// …`) but every line it
   shows is in the file. Code that does not exist yet (planned) is marked as such in
   the line before it and never presented as working. `tests/guide-snippets.test.ts`
   compares every snippet introduced by a path with that file.
5. **Examples.** One or two more cases from other fragments (notes, system.files, fsm-process,
   the build family), each with its path and what it shows that hello does not.
6. **The demo.** What to run and what to look at:

   ```sh
   cd apps/template && node scripts/run.ts serve   # then open http://localhost:8080
   ```

   Run it yourself before writing it down. A demo that needs a host the sandbox lacks says so.
   The site's live demos (*Why*, *Elements*, *Runs everywhere*) are linked by page name.
7. **Reference.** A table of the interface the page covered: name, signature or shape, where it
   is declared (path), status.

## Status markers

| Marker | Means |
| --- | --- |
| **Status: today** | the code does it, and fragments use it |
| **Status: planned** | decided, not built: say what holds today beside it |

A page never names a decision record, a ticket, a pull request, a branch or a date: a reader of the
site can't open them, and they go out of date. Say what holds now.

## Diagrams

- Draw with the kit, `site/scripts/diagram-kit.mjs`, in a script of your own:
  `site/scripts/guide-diagrams/<NN>-<topic>.mjs` (one script may draw several pages' diagrams:
  `01-02.mjs`, `05-06.mjs`, `07-09.mjs`), which writes `docs/diagrams/guide/<NN>-<name>.svg`
  through `writeSvg(OUT, ...)` (`OUT` from `./out.mjs`). `node site/scripts/guide-diagrams/index.mjs`
  runs every script; commit the script and the SVGs. `l0-l1.mjs` is the example to copy.
- **The canonical lanes.** Every diagram calls `lanes(height, { focus, subtitles })` and places
  parts in the lanes they belong to (`lane(id)`, `inner(id)`, `cols(id, n)`, `runtimeCols()`):
  Clients | Edge | App runtime (views | commands | adapters, the registry under them) | Server parts
  | Host services. Never move a lane, never reorder the runtime's columns, never put a part in
  another lane than the overview's. Keep the places of `PLACES` in `l0-l1.mjs` for the parts the
  overview has.
- **Zoom by adding, not by moving.** An L2 diagram keeps the L0 layout and adds detail inside the
  lane or the boundary it is about. Parts outside its focus stay where they are, dimmed:
  `lanes(h, { focus: [...] })` and `part(..., { dim: true })`, `arrow(..., { dim: true })`. A
  diagram may be taller than the overview to make room inside a lane; it is never narrower, and
  keeps `GRID.width`.
- **Colours, glyphs and arrows only from the kit.** One `part` kind per kind of thing
  (`KINDS`), one `arrow` kind per interaction (`ARROWS`): an adapter calling its server part is
  `rpc`, a lookup `lookup`, a view action running a command `call`, a change `emit`, a Workflow
  `workflow`, A2UI `a2ui`, a client request `http`, code loading `load`, a part using or holding
  another `plain`. The runtime's own machinery (the link, the envelope, the loaded worker) is the
  `runtime` kind; the host's other services (the catalog, placement) are `registry`. No colour written by
  hand. If a diagram needs a kind the kit lacks, add it to the kit and the legend in the same
  commit, and tell the other writers.
- **Names from the legend.** A part's title uses the legend's name (*server part*, never *server
  half*; *view hub*, *gateway*, *keyed instance*), or the code's own name in backticks
  (`` `defineServer(methods)` ``). Labels are short; the prose explains.
- **Name the parent.** Right under the image, one italic line names the diagram's level, its parent
  and what it zooms into: `*Level 2: zooms into the commands column of the app runtime lane of
  [one fragment in the lanes](01-architecture.md) (level 1).*` The parent is the overview (level 0)
  or one fragment in the lanes (level 1); the diagram keeps that parent's places.
- **Sequences** number their steps with `badge(n, x, y, kind)` in the colour of the step's arrow,
  and the page's text lists the same numbers.
- **Accessible.** Each `writeSvg` gets a title and a description that says, in sentences, what
  the diagram shows: a reader without the picture learns the same.
- **Check.** After `index.mjs`, every SVG parses (`xmllint --noout docs/diagrams/guide/*.svg`),
  and look at it: `google-chrome --headless --no-sandbox --screenshot=/tmp/d.png
  --window-size=1280,900 file://$PWD/docs/diagrams/guide/<name>.svg`. No text may run out of its
  box or lane (a 148-pixel runtime column holds about 20 characters per line at the kit's size).

## Tone

The repository's documentation style (`CLAUDE.md`, `docs/module-readme.md`): plain words, short
sentences, present tense, the reader as "you". Write for a developer who knows TypeScript and
has not seen the platform. Show an example before the rule. No marketing words, no "simply",
no future promises outside a status marker. One name per thing, the legend's.

## Before committing

- `node site/scripts/guide-diagrams/index.mjs` and `xmllint --noout docs/diagrams/guide/*.svg`;
- `pnpm exec vitest run tests/guide-snippets.test.ts`;
- the page in `site/site.json` (`files` and the nav group);
- if the site can be built here, `pnpm exec sw-site check site` (it fails on a broken link).
