# @statewalker/fragment.matrix

Matrix chat in the workbench: a Matrix view that frames the browser Matrix client of cellb.dev's
[`apps/matrix`](https://github.com/statewalker/cellb.dev/tree/main/apps/matrix) on the client's own
origin, pointed at a Matrix homeserver. The homeserver is not run here. It is the unchanged
[matrix-workers](https://github.com/nkuntz1934/matrix-workers) app on CellB, started with
`pnpm matrix node` or `pnpm matrix browser`. The fragment's two settings say where the client and
the homeserver are.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.matrix/<name>`)

| Command | Title | Access | Exposed to |
| --- | --- | --- | --- |
| `show` | Matrix | read |  |

**View types**

`org.statewalker.matrix/matrix`

**Menu items and keys**

- View: Matrix (`show`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/help-source` | workspace | any |  |

**Settings**

| Setting | Default | In the settings dialog |
| --- | --- | --- |
| `org.statewalker.matrix/client` | `""` | Client (string, group `org.statewalker.matrix/matrix`) |
| `org.statewalker.matrix/homeserver` | `""` | Homeserver (string, group `org.statewalker.matrix/matrix`) |

**Halves**

- Client half (`../client/client.tsx`): the components `MatrixPanel`.

**Requires**

`system.l10n/api` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- `show` opens the Matrix view (one per app runtime; who is signed in to Matrix is the frame's own,
  per browser). It is for people only: agents get no tool for it.
- The view frames `client` with `?hs=<homeserver>`. Before framing, its panel asks the homeserver
  (`GET <homeserver>/_matrix/client/versions`). When nothing answers, the view says so and names
  the command that starts it, `pnpm matrix node`. Retry reads the settings again and asks again.
  Open in a new tab opens the client on its own.
- The frame is sandboxed (`allow-scripts allow-same-origin allow-forms allow-popups`): the page a
  setting names runs on its own origin but never navigates the workbench. The panel always shows
  the framed page's origin (and the homeserver), since a member who may change the runtime's
  settings chooses what every member's view frames.
- The settings, with the addresses `pnpm matrix node` prints as defaults:
  - `client`: the client page, `http://localhost:5173/__cellb/client.html`;
  - `homeserver`: the homeserver, `http://127.0.0.1:8008`. Empty: the client keeps its own origin
    as its homeserver, which is the browser installation (below), and the panel asks nothing.
- A client address that is not an absolute http(s) URL is not framed; the view says so.
- No server part, no Durable Object class: the settings are all its state (research note
  [matrix-on-the-platform](https://github.com/statewalker/statewalker-root/blob/main/subjects/platform/research/matrix-on-the-platform.md),
  option C).
- Without a server, the view says what it needs and who can give it, and leads to its help page.

## Requires

- `@statewalker/system.l10n` (`L10n`) for its texts, and the runtime's `Views` for its view.
- For the client half: `@statewalker/core.shell.browser`, `@statewalker/core.ui.view-shadcn`
  and React.
- A running Matrix homeserver and its client: a checkout of
  [statewalker/cellb.dev](https://github.com/statewalker/cellb.dev) with `pnpm install` run in it.

## Use

```ts
import { testApplication } from "@statewalker/core.host.node/testing";
import matrix from "@statewalker/fragment.matrix";
import { ShowMatrix } from "@statewalker/fragment.matrix/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([l10n, workbench, matrix], { owner: "alice" });
const { surfaceId } = await app.run(ShowMatrix); // "matrix"
// its model: { client: "http://localhost:5173/__cellb/client.html",
//   homeserver: "http://127.0.0.1:8008",
//   frame: "http://localhost:5173/__cellb/client.html?hs=http%3A%2F%2F127.0.0.1%3A8008", … }
```

An application includes it by listing `org.statewalker.matrix` in its `Application.fragments`
(and its layout can open it: `{ command: ShowMatrix.id }`).

### Against CellB on Node

In cellb.dev's `apps/matrix`, run `pnpm matrix node`. It starts the homeserver on CellB in Node
(`http://127.0.0.1:8008`) and serves the client (`http://localhost:5173/__cellb/client.html`):
the fragment's defaults. Open the workbench and the Matrix view; register and chat in the frame.
For other addresses, change the settings `client` and `homeserver` (Settings, group Matrix), then
press Retry. An address without `https://` gets it, and one of this computer `http://`.

### Against CellB in a browser tab

In cellb.dev's `apps/matrix`, run `pnpm matrix browser`, open the host tab it prints
(`http://localhost:5173/__cellb/`) and keep it open: it runs the homeserver in that browser. Set
the fragment's `homeserver` setting to empty, so the client uses its own origin, and press Retry.

- Open the workbench in the **same browser**, at a `localhost` address (not `127.0.0.1`). The
  framed client reaches the homeserver through the host tab's ServiceWorker, and a browser shares
  a ServiceWorker with a frame only on the same site (`localhost` and `localhost:5173` are; a
  different host name is not).
- With no homeserver set, the panel cannot ask the homeserver itself; the client page says when
  the host tab is not running.

## Test

- `tests/contract.test.ts`: its id and command (not for agents), its tokens plain data, a command,
  a view and two settings and no server part, the defaults `pnpm matrix node` prints, and
  `frameUrl` (the client with `?hs=`, a client left as it is with no homeserver, no frame for a
  non-http(s) address).
- `tests/view.test.ts` (Node): Show opens the view with the addresses of the settings; Retry
  (`refresh`) takes a setting changed since; its texts in French from the sidecar.
- `tests/client.test.tsx` (jsdom): the panel frames the client when the homeserver answers; says
  that nothing answers, names `pnpm matrix node` and runs `refresh` on Retry when it does not;
  asks nothing and frames the client on its own origin with no homeserver set.
- `tests/l10n.test.ts`: the sidecar has every text in de, fr and ru.
- `node tests/e2e/run.ts` (Chromium, needs the cellb.dev checkout: `MATRIX_APP`, by default
  `../cellb.dev/apps/matrix` beside this repository): starts `pnpm matrix node`, serves a test
  application's workbench whose layout opens the Matrix view (the Node host), and in the frame
  registers a user, creates a room and sends a message, shown as sent. Then it stops the
  homeserver, presses Retry, and sees the view name `pnpm matrix node`. Build first:
  `pnpm --filter "@statewalker/fragment.matrix..." run build`. Not part of `pnpm test`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
