# Template: start an application in five steps

The smallest application of the platform: an application definition with its brand, the platform
version it runs on, and one fragment, `hello`, with a client half (a view and a `greet` command)
and a server half (a fragment Durable Object counting the greetings in SQLite). Everything else,
the build, the launch configurations, the boot of the kernel and the core fragments, CellB's
ServiceWorker and shard worker, comes from two packages:

- [`@statewalker/app-shell.node`](../../packages/app-shell.node): the `app-shell` command, which
  builds the app into `dist/` and launches it (`browser`, `node`, `wrangler`, `celld`), and the
  same `launch` for the tests;
- [`@statewalker/app-shell.browser`](../../packages/app-shell.browser): `startApp`, which reads
  `launch.json`, boots the platform with the server halves where the launch configuration runs
  them, and serves the host's relayed endpoints.

```sh
pnpm --filter @statewalker/template.app... run build   # from the repository root
cd apps/template
pnpm start:browser    # or start:node, start:wrangler, start:celld
```

## The five steps

1. **Copy this folder** to `apps/<name>/` and rename the package in `package.json`
   (`@statewalker/<name>.app`). `pnpm install` from the repository root links it.
2. **Name and brand it** in `application.json`: its `id` (the prefix of everything it stores in
   the browser), its `brand` (name, logo, colour tokens for light and dark), the fragments it
   installs at its first start (`baseline`) and the views open then (`layout`).
3. **Write its fragments** in `fragments/<name>/`, as `fragments/hello/` does:
   `fragment.jsonc` (id, version, aspects), `fragment.client.jsonc` (views, commands, menus, texts)
   with `client/index.tsx`, and, for a server half, `wrangler.jsonc` with `server/index.js`. Add
   each to `baseline` to install it at the first start.
4. **Render it** in `src/main.tsx`: `startApp({ application, platform })` boots it; the page
   renders `WorkbenchView` with whatever chrome the app wants. `startApp`'s options cover what
   differs between apps (the agents, the tasks, the locale, the server halves' boot options).
   Keep `platform.json`'s shared modules and their ranges in step with the platform.
5. **Build, launch and test it**: `pnpm run build`, then `pnpm start:<configuration>`; copy
   `tests/hello.e2e.test.ts`, which runs on every launch configuration that can start here
   (`NOTES_RUNTIMES` picks them).

## The launch configurations

| Command                | Server halves                                                          |
| ---------------------- | ---------------------------------------------------------------------- |
| `pnpm start:browser`   | CellB in the page's origin: a ServiceWorker and shard workers, OPFS    |
| `pnpm start:node`      | CellB on Node, one fragment host for every server half                 |
| `pnpm start:wrangler`  | `wrangler dev`, one per server half, behind the app's server           |
| `pnpm start:celld`     | `celld dev` (the binary at `CELLD_BIN`, else `~/.cache/celld/celld`)   |

Each prints the URL it serves (`--port`, else `PORT`, else 4173). `pnpm start` is `browser`.

## What the tests show

`tests/hello.e2e.test.ts`, once per launch configuration:

- the app opens on the hello view; the name typed and Greet pressed runs `org.statewalker.hello/greet`
  on the command bus, which the server half answers and counts;
- the count survives a reload (it is the server half's), and `/fragments/org.statewalker.hello/greetings`
  answers the page directly: 400 for an empty name, 404 for a path or a fragment that is not there;
- the settings window opens, and on two phones (Playwright's iPhone 14 and Pixel 7) the app shows
  one panel, nothing wider than the screen, and the More menu.

`SCREENSHOTS=<dir> pnpm test` saves screenshots of these steps in `<dir>`.
