# Files

statewalker-platform's old `apps/files` on the platform (statewalker/statewalker-root#827): the
explorer over every storage (S3 buckets among them), the editors (Markdown with its preview, rich
text, images, PDF, text in CodeMirror) and the workbench (menus, dialogs, notifications,
settings). Its fragments are the platform's `system.files`, `system.explorer`, `system.s3`,
`system.l10n` and `system.workbench`, and `org.statewalker.markdown`, `.portable-text`, `.image`,
`.javascript` and `.pdf`; `system.peers` is offered to add while it runs. Moved out of
`apps/platform-model` into a folder of its own by statewalker-platform#338: like every application
it is a configuration of fragments, its hosts and its tests. On its first start at the old app's
origin its page carries the old app's data over (`node scripts/run.ts serve browser 4173`).

```sh
pnpm --filter "@statewalker/files.app^..." run build   # the packages it uses, from the root
cd apps/files
pnpm serve            # its page, the app runtime in this process; `pnpm serve browser`: CellB in the tab
node scripts/run.ts node   # its part of the scenario on a host: node, workerd, cloudflare, cellb, bun, browser
pnpm test
```

The S3 step needs an endpoint: `S3_TEST_ENDPOINT` (default `http://127.0.0.1:9000`, a local
RustFS: `docker run -d --name rustfs -p 9000:9000 rustfs/rustfs`) with `S3_TEST_ACCESS_KEY` and
`S3_TEST_SECRET_KEY` (default RustFS's `rustfsadmin`); without one it is skipped.

## Layout

```
application.ts          filesApp: its fragments, brand and setting defaults
catalog.ts              what its hosts can run: the application, its fragments (and system.peers,
                        offered), their sidecars
src/hosts/entry-*.ts    the Worker per host: workerd (and Cloudflare), CellB on Node, CellB in a tab
src/hosts/backends.ts   the storage backends it enables beside each host's own: S3
wrangler.jsonc          the Worker's Durable Objects, as CellB on Node and wrangler read them
web/                    the page: index.html, main.tsx (its first files, the old app's data carried
                        over), styles.css, cellb-host.ts
scripts/build.ts        workerd/ and web/build/ (EmbedPDF vendored); the application as devkit's hosts run it
scripts/run.ts          `<host>`: its part of the scenario; `serve [node|cellb|browser] [port]`: its page;
                        `screenshots`: its views into tests/screenshots/
scripts/scenario.ts     the S3 step, on every host
scripts/page.ts         its page driven by clicks (the browser host); scripts/phone.ts on phones
tests/                  the application on the in-process host
```

## Its views

Its page opens on the view of its layout (`layout` in `application.ts`, statewalker-platform#340):
the explorer, which `node scripts/run.ts browser` checks before the scenario.
`node scripts/run.ts screenshots` takes its views on the browser host at deviceScaleFactor 2:
- [at start](tests/screenshots/1-start.png): the explorer, a new runtime's first files;
- [in use](tests/screenshots/2-in-use.png): a note in the Markdown editor, its properties beside;
- [an image](tests/screenshots/3-image.png) in its viewer;
- [at phone width](tests/screenshots/4-phone.png).

Every view is a view object of the runtime. The explorer is drawn from A2UI with the page's tree;
the editors and viewers are drawn by their fragments' client halves (CodeMirror, the image, the
PDF and rich-text viewers). Two gaps are filed:
- statewalker/statewalker-platform#358: the Markdown rendition draws no lists;
- statewalker/statewalker-platform#360: a small image is stretched to the panel's width.

## What the tests show

`node scripts/run.ts <host>` (the CI jobs `files (<host>)`):

**S3** (when an endpoint answers, see below), in an `alice/files` runtime, its key sealed in
alice's vault by a page holding her password:
  - an S3 storage added by command and mounted as `s3-team-bucket`; no answer
    carries its secret key;
  - write, read, new folder, `copy-to` from another mount (a file and a folder), `move-to`
    out, rename, duplicate, delete, each checked in the bucket itself;
  - a bucket file opens in the Markdown editor;
  - a wrong key is reported; changing the bucket without the key is refused;
  - test, then remove (the bucket is kept).

In the browser run, the page is then driven by clicks, with an agent connected to the same
runtime:
- open a note (the agent sees its editor), type, save; the agent types and the page shows it;
- File > New File… answered in its dialog; the context menu's Rename…;
- the Delete key's dialog, which the agent sees too; Ctrl+C's notification;
- open a PDF: the page loads the PDF fragment's client half, and EmbedPDF draws the pages;
- View > Display Language… picks French: menus, dialogs, the settings and the page follow; a
  reload keeps it, and dark mode the same way (both stored in the user's profile);
- the app in several states: tree and editor, a context menu, a dialog, image and File
  Properties, a file panel, settings, French, the Add S3 Storage dialog, a mounted bucket, two at
  phone width, dark mode.
- a folder of 2000 files, scrolled to its end; a second explorer on `docs/`; a note in the
  rich-text editor after the setting picks it; Browser Storage mounted and written to by the
  runtime, then listed in Settings › Mounts.
- the toolbar's icons load; clicking an open file shows its tab; Open With lists the editors by
  name; upload from the toolbar and a folder's context menu, and Download.
- typing in an editor writes the file with no Save; at phone width, the context menu's Properties
  replaces the explorer on screen with welcome.md's properties.
- the explorer by keys (Up, Shift+Down), F2 renaming in place, a row's "…" menu, the list mode
  and a sibling folder from the breadcrumb; File Properties following the tab in front.

Then phones (iPhone 14 portrait and landscape, Pixel 7, with touch, scripts/phone.ts), and the old
apps/files' data in this browser carried into the application on its first start
(system.s3's `migrateFilesAppData`).

Screenshots go to `data/browser.png`, `data/browser-phone.png`, `data/browser-pdf.png`,
and `data/files-*.png`.

The tests run the application in process: the explorer (`explorer`, `explorer-nav`), the editors
(`editors`, `resource-views`), mounts (`mounts`, `user-mounts`, `profile-write`), identity and
access (`auth`, `access`), the edge and what it serves (`edge`, `http`, `forward`, `mcp`,
`discovery`, `peers`, `naming`), the hosts (`backends`, `cellb-server`, `cloudflare`,
`serve-restart`), its build (`build`) and its scenario in process (`scenario`).

## What will surprise you

- `S3 platform-model at http://…: SignatureDoesNotMatch (HTTP 403)` as an explorer row under an
  S3 project: the stored key is wrong. S3 Storages > Edit… takes a new one. `TypeError: Failed
  to fetch` there instead, in the tab, means the bucket's CORS refuses the page's origin.
- `(no S3 endpoint: the files application's S3 step is skipped)`: no endpoint answered; start RustFS.
