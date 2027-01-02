# Files

A file manager and editor in the browser: browse every storage in the explorer, S3 buckets among
them, keep folders under git (their branch, changes and conflicts show beside the files), and open files in the editors for Markdown with its preview, rich text, images, drawings (SVG), PDF and
plain text in CodeMirror. It has the workbench's menus, dialogs, notifications and settings, in
several languages and in dark mode.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Application** `org.statewalker.app.files`, "Files", version 1.0.0.

**Fragments:** [`system.files`](../../fragments/system.files), [`system.l10n`](../../fragments/system.l10n), [`system.workbench`](../../fragments/system.workbench), [`system.help`](../../fragments/system.help), [`system.explorer`](../../fragments/system.explorer), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.svg`](../../fragments/org.statewalker.svg), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`system.s3`](../../fragments/system.s3), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git).

**Opens on:** `system.explorer/show-explorer`.

**Hosts:** `node`, `workerd`, `cloudflare`, `cellb`, `bun`, `browser`.
<!-- provides:end -->

`system.peers` is in its catalog, offered to add while it runs. Its storage backends, beside each
host's own, are in `src/hosts/backends.ts`: S3. On its first start at the old `apps/files`
origin, its page carries the old app's data in this browser over (system.s3's
`migrateFilesAppData`; `node scripts/run.ts serve browser 4173`).

Its page opens on the explorer, with a new runtime's first files in it.
`node scripts/run.ts screenshots` takes its views on the browser host at deviceScaleFactor 2:

- [at start](tests/screenshots/1-start.png): the explorer, a new runtime's first files;
- [in use](tests/screenshots/2-in-use.png): a note in the Markdown editor, its properties beside;
- [a folder under git](tests/screenshots/13-git.png): its branch and changes in the explorer, the
  Git panel, the changed lines in the editor;
- [an image](tests/screenshots/3-image.png) in its viewer;
- [at phone width](tests/screenshots/4-phone.png);
- [rich text](tests/screenshots/5-rich-text.png): a note in the rich text editor, its toolbar the kit's Toolbar;
- [in Arabic](tests/screenshots/6-arabic-rtl.png): "in use" in the workbench's right-to-left fixture, the page with `dir="rtl"`: the explorer at the start (the right), the properties at the end;
- [a conflict](tests/screenshots/7-conflict.png): a note typed in while another writer wrote it, the editor offering Keep mine and Take theirs;
- right-to-left, in Arabic: [the explorer's context menu](tests/screenshots/8-rtl-menus.png), [the File menu](tests/screenshots/9-rtl-file-menu.png), [a dialog](tests/screenshots/10-rtl-dialog.png) and [the settings](tests/screenshots/11-rtl-settings.png).

Every view is a view object of the runtime. The explorer is drawn from A2UI with the page's tree;
the editors and viewers are drawn by their fragments' client halves (CodeMirror, the image, the
PDF and rich-text viewers). Two known limits:

- the Markdown rendition draws no lists;
- a small image is stretched to the panel's width.

## Requires

- Node 24 and pnpm (through corepack: `corepack enable`).
- The workspace packages it imports, built first: `pnpm --filter "@statewalker/files.app^..." run build`.
- Per host of the scenario: workerd and wrangler come with its dependencies (`workerd`,
  `cloudflare`: `wrangler dev` in local mode, nothing deployed); `bun` needs Bun on the `PATH`
  (or `BUN=/path`); `browser` and `screenshots` need Chromium, the machine's Chrome or
  Playwright's (`pnpm exec playwright-core install chromium`; `CHROME=/path` picks another).
- For the S3 step, an S3 endpoint: `S3_TEST_ENDPOINT` (default `http://127.0.0.1:9000`, a local
  RustFS: `docker run -d --name rustfs -p 9000:9000 rustfs/rustfs`) with `S3_TEST_ACCESS_KEY`
  and `S3_TEST_SECRET_KEY` (default RustFS's `rustfsadmin`). Without one the step is skipped.

## Use

```sh
pnpm --filter "@statewalker/files.app^..." run build   # the packages it uses, from the root
cd apps/files
pnpm build                 # workerd/ and web/build/ (PDFium vendored)
pnpm serve                 # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
pnpm test                  # the application in process
node scripts/run.ts node   # its part of the scenario on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm screenshots           # its views into tests/screenshots/
```

`pnpm serve [node|cellb|browser] [port]` serves its page for a person, on port 8080 unless given.
Each host also has a script of its own: `pnpm node`, `pnpm workerd`, `pnpm cloudflare`,
`pnpm cellb`, `pnpm bun`, `pnpm browser`.

## Test

The `tests/` files run the application in process, on Node, in the `ci` job:

- the explorer: `explorer`, `explorer-nav`;
- the editors: `editors`, `resource-views`;
- mounts: `mounts`, `user-mounts`, `profile-write`;
- identity and access: `auth`, `access`;
- the edge and what it serves: `edge`, `http`, `forward`, `mcp`, `discovery`, `peers`, `naming`;
- the hosts: `backends`, `cellb-server`, `cloudflare`, `serve-restart`;
- its build (`build`) and its scenario in process (`scenario`).

`node scripts/run.ts <host>` (the CI jobs `files (node)`, `files (workerd)`, `files (cellb)`,
`files (bun)`, `files (browser)` and `files (cloudflare)`) runs its part of the cross-host
scenario. In the browser, it first checks that its page opens on the explorer.

**S3** (when an endpoint answers), [scripts/scenario.ts](scripts/scenario.ts), in an
`alice/files` runtime, its key sealed in alice's vault by a page holding her password:

- an S3 storage added by command and mounted as `s3-team-bucket`; no answer carries its secret key;
- write, read, new folder, `copy-to` from another Mount (a file and a folder), `move-to` out,
  rename, duplicate, delete, each checked in the bucket itself;
- a bucket file opens in the Markdown editor;
- a wrong key is reported; changing the bucket without the key is refused;
- test, then remove (the bucket is kept).

In the browser run, the page is then driven by clicks ([scripts/page.ts](scripts/page.ts)), with
an agent connected to the same runtime:

- open a note (the agent sees its editor), type, save; the agent types and the page shows it;
- File > New > New File… answered in its dialog; the context menu's Rename…;
- the Delete key's dialog, which the agent sees too; Ctrl+C's notification;
- open a PDF: the page loads the PDF fragment's client half, and EmbedPDF draws the pages;
- View > Appearance > Display Language… picks French: menus, dialogs, the settings and the page follow; a
  reload keeps it, and dark mode the same way (both stored in the user's profile);
- the app in several states: tree and editor, a context menu, a dialog, image and File
  Properties, a file panel, settings, French, the form of an S3 bucket, a mounted bucket, two at
  phone width, dark mode;
- a folder of 2000 files, scrolled to its end; a second explorer on `docs/`; a note in the
  rich-text editor after the setting picks it; Browser Storage mounted and written to by the
  runtime, then listed in Settings › Mounts;
- the toolbar's icons load; clicking an open file shows its tab; Open With lists the editors by
  name; upload from the toolbar and a folder's context menu, and Download;
- typing in an editor writes the file with no Save; at phone width, the context menu's Properties
  replaces the explorer on screen with welcome.md's properties;
- the explorer by keys (Up, Shift+Down), F2 renaming in place, a row's "…" menu, the list mode
  and a sibling folder from the breadcrumb; File Properties following the tab in front.

Then phones (iPhone 14 portrait and landscape, Pixel 7, with touch,
[scripts/phone.ts](scripts/phone.ts)), and the old apps/files' data in this browser carried into
the application on its first start. Its screenshots go to `data/browser.png`,
`data/browser-phone.png`, `data/browser-pdf.png` and `data/files-*.png`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Applications**, layer 7 of 7: configurations of fragments, each with its hosts, its page and its tests.

- Builds on: [`core.host`](../../packages/core.host), [`core.host.browser`](../../packages/core.host.browser), [`core.host.node`](../../packages/core.host.node), [`core.host.workerd`](../../packages/core.host.workerd), [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`devkit.app.node`](../../packages/devkit.app.node), [`org.statewalker.compare`](../../fragments/org.statewalker.compare), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.folder-sync`](../../fragments/org.statewalker.folder-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.image`](../../fragments/org.statewalker.image), [`org.statewalker.javascript`](../../fragments/org.statewalker.javascript), [`org.statewalker.markdown`](../../fragments/org.statewalker.markdown), [`org.statewalker.office`](../../fragments/org.statewalker.office), [`org.statewalker.pdf`](../../fragments/org.statewalker.pdf), [`org.statewalker.portable-text`](../../fragments/org.statewalker.portable-text), [`org.statewalker.svg`](../../fragments/org.statewalker.svg), [`system.explorer`](../../fragments/system.explorer), [`system.files`](../../fragments/system.files), [`system.help`](../../fragments/system.help), [`system.l10n`](../../fragments/system.l10n), [`system.peers`](../../fragments/system.peers), [`system.s3`](../../fragments/system.s3), [`system.workbench`](../../fragments/system.workbench).
- Used by: nothing.
<!-- layer:end -->

## Layout

```
application.ts          filesApp: its fragments, brand and initial layout
catalog.ts              what its hosts can run: the application, its fragments (and system.peers,
                        offered), their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
src/hosts/backends.ts   the storage backends it enables beside each host's own: S3
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx (its first files, the old app's data carried
                        over), styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (PDFium vendored); the application as devkit's hosts run it
scripts/run.ts          `<host>`: its part of the scenario; `serve [node|cellb|browser] [port]`: its page;
                        `screenshots`: its views into tests/screenshots/
scripts/scenario.ts     the S3 step, on every host
scripts/page.ts         its page driven by clicks (the browser host); scripts/phone.ts on phones
tests/                  the application on the in-process host
```

## What will surprise you

- `S3 platform-model at http://…: SignatureDoesNotMatch (HTTP 403)` as an explorer row under an
  S3 project: the stored key is wrong. its Configure button takes a new one. `TypeError: Failed
  to fetch` there instead, in the tab, means the bucket's CORS refuses the page's origin.
- `(no S3 endpoint: the files application's S3 step is skipped)`: no endpoint answered; start RustFS.
