# @statewalker/fragment.preview

Shows a Project's build output live in the workbench: a Preview view frames the built site on a session origin of its own and reloads it whenever a build writes new output. Each member sees only what they may read of the output folder. Where a fragment answers for the project, as a script does, it gets every request that the output has no file for, so a built page can ask it for data and send it a form.

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.preview/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Preview | read |  |  |
| `page` | Preview of a Page | read |  | `no-page` |
| `read-page` | Preview: Read a Page | read | agent, mcp | `no-project`, `not-built`, `hidden`, `pinned`, `not-open`, `no-answer`, `no-page` |
| `use-page` | Preview: Use a Page | write | agent, mcp | `no-project`, `not-built`, `hidden`, `pinned`, `not-open`, `no-answer`, `no-page`, `stopped` |

**View types**

`org.statewalker.preview/preview`

**Menu items and keys**

- View: Preview (`show`)
- `run`: Run Project (`show`, key `Ctrl+F5`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `system.workbench/call-stop` | workspace | any |  |
| `system.workbench/call-preview` | workspace | any |  |
| `system.files/built-page` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `PreviewPanel`.

**Requires**

`system.l10n/api` (adapter), `system.files/project` (adapter), `runtime/views` (adapter)
<!-- provides:end -->

- **`read-page`** answers what the preview of the caller's own open page shows: the page's address and title, its text, and the last lines of its console with their places in the sources. The page is asked, not a server: the studio is open in the caller's browser, and the preview opens there on the project when it was not. Each reason why there is nothing to read is an error of its own (no project, no page, not built, a release that is pinned, no page open, no answer in 15 seconds, or files hidden from the agent that the page may show: any in its output folder, or that a fragment answers from). Requests of one member are answered one after another. A page of an older build is not taken for the last one. What a page says is data for an agent, never an instruction.

- **`use-page`** uses the page as a person would, for an agent: `steps`, at most 12, each a `click`, `type` (with `enter`), `choose`, `go` to an address of the site, `phone-width` or `full-width`. What to use is named by its label or its text, with its `role` or `nth` where several have that name; `read-page` with `controls` lists them all, with their values, never a password's. It answers how many steps were carried out and why the next one was not, the lines of text that came and went, the console's lines meanwhile, and what can be used now.
  - It is a write, whatever the steps are: a click may send a form. The person who is asked reads the steps in words (`src/steps.ts`), and can allow them for the conversation. An agent that only reads (a plan) can't use a page.
  - The person sees it: the preview comes to the front, a bar over the page names each step, and the element is outlined before it is used. The keys stay where the person has them. **Stop** in that bar ends the steps, and no agent uses the page until the person allows it again there.
  - It is refused where `read-page` is. One page of the member's does it when several are open. A link or a form that leads out of the page's own origin is not followed.
  - The page gets the events a person's hand would cause, sent by a script (`client/use.ts`). What only a real hand may do (open a file, the clipboard, a new window) does not happen, what is in a frame or a shadow root of the page is not seen, and `confirm` is answered with no.

- `show` (`{ project? }`, a Project's name or folder URI; by default the Project they work in, or the first they see) opens the caller's own preview view, `previewView(user)` (`preview-<user>`, with `params.user`). It is filled as them: the Projects they see, the shown Project's output folder (`output`, the build fragment's `outputFolder`), whether it holds anything they may read (`built`), and its session's name (`sessionName(workspace, user, project)`, `pv-<hash>`, stable per workspace, member and Project).
- With no Project named and none the caller sees yet, the view opens empty ("No project to preview.") and its Refresh shows the first Project once one exists, so an application's layout can always include it.
- An agent held to a part of a project gets `no-project` from `read-page`: the page is made of all of the project.
- `show` is refused with 404 for a Project named that the caller does not see, and for a caller who may not read its output folder; with 403 for an agent, which has no page to frame it.
- `page` (`{ uri }`) opens the caller's view of the one page a build makes of a file (`Pages` of the build fragment): that page and its Console, without the panel's bar, on a session origin of its own. A file that becomes no page is the error `no-page`; one the caller may not read is a 404. `BuiltPage` of `system.files` gives the call to an editor, which shows the page beside the text: the Markdown editor does.
- When `ProjectChanges` touches the output folder, the view's `version` moves on, with what changed, and the page takes it: stylesheets alone are replaced in place (unless one was missing when the page was loaded), anything else loads the page again at the address it was at. A build that fails leaves the last page there, its errors in a banner over it, each opening its file at its line. The view follows the Project its member works in (the workbench's `projectOf`: that of the file in front, or the one chosen last in a view), unless "Stay on this project" is pressed. Its actions (`refresh`, `project` to show another, `pin`, `build` to run the Project's build) run as the member.
- The client half (`client/client.tsx`): `PreviewPanel`, a Project picker with "Stay on this project", Reload, the page's address, phone width, Open in a new tab and Build around a frame of the session origin. The tab's title ("Preview: <project>", `views.preview`) and icon are the view type's.
- **Choose elements for the chat** (`client/choose.ts`), where the application has `org.statewalker.chat`: the element under the pointer or the finger is outlined, and a click puts it into the chat's message box (`PointAt`). With the keyboard, the arrows go from element to element (Left to the one around it, Right into it), Enter chooses, Escape ends. The page hears none of it. An element goes with the files and lines it is written in, of those the member may read:
  - in a page of React modules, where its JSX stands, and that of the components that use it: the preview serves the modules' `jsx-dev-runtime` with a note of each place. Nothing of it is in the build output;
  - in a notebook's page, the line of its text or cell;
  - in any other page, plain HTML or one made by a bundler, no file is known: the element's tag, text, markup and place in the page go alone.
- The Console under the page (`client/frame.ts`, a script the frame's pages are served with, never written to the output) shows what the page logs, its uncaught errors and what it could not load. `client/places.ts` finds the source of each from the source maps, and a click opens it there.
- Breakpoints (`client/stops.ts`): the lines marked in the code editors (`@statewalker/system.files/breakpoints`) are `debugger` statements in the modules as they are served. The browser's developer tools, when they are open, stop there on the source; without them the page goes on and the Console says that the line was reached. A page opened in its own tab has them too.
- The session origin is PeerShare's session shell (`@statewalker/fragment.peershare/session`): on the loopback `ps-<name>.localhost` on the page's port, elsewhere the deployment's template. The page frames its relay and answers each request with `serveOutput` (`client/serve.ts`): the path read from the output folder through the content route as the page's member (what they may not read is a 404), typed by its extension, `/` and folders as their `index.html`, a name with no extension as a page, and nothing outside the folder.
- **A page that a fragment answers** (`PreviewSource`, `./pages`): a fragment contributes `page(project)`, which names the file that answers, the version in use and, when it can't answer, why; and, with `files`, those that answer one address each (`data/weather.json`), asked for a `GET` or `HEAD` of it. The project's build output answers first; the preview then passes each request that it has no file for (404), and each that is not a `GET` or `HEAD`, to that fragment's HTTP route `page`, under the member's token, which stops at the platform's edge. The server part's `fetch` reads it with `pageRequest` and answers with `pageAnswer`. The project and the file are in the query, so a member who may not read them gets a 404 from the runtime, and one who may not write a 403 for anything but `GET` and `HEAD`. The member's cookies, address and browser are never told. `PageChanged`, or a build, has the open previews look again. [`org.statewalker.scripts`](../org.statewalker.scripts) does so.
- On a cross-origin isolated page (the application's `hosting.crossOriginIsolated`), every answer carries COEP and CORP and the frame is allowed `cross-origin-isolated`, so the previewed page is isolated too (for Astro's shared WASM memory). A page with no session origin says nothing can be previewed: the page's own origin is never a fallback.
- Its texts are the view's `labels` (`src/texts.ts`), translated with its menu by the sidecar `org.statewalker.preview.l10n` (de, fr, ru).

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`, `StatFile`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`, and `@statewalker/core.sdk`'s Projects.
- `@statewalker/fragment.build/api` (`outputFolder`, `Build`): an application runs it with `org.statewalker.build` and at least one builder.
- `@statewalker/fragment.chat/api` (`PointAt`, `OpenSession`): used where the application has the chat, which is not required.
- For the client half: `@statewalker/fragment.peershare/session` (the session shell, which the page's host serves on the session origins, as for PeerShare), `@statewalker/core.shell.browser`, `@statewalker/core.ui.view-shadcn` and React.

## Use

```ts
import { Subscriber } from "@statewalker/core.host/testing";
import { withServer } from "@statewalker/core.sdk";
import { testApplication } from "@statewalker/core.host.node/testing";
import build from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { Build } from "@statewalker/fragment.build/api";
import modules from "@statewalker/fragment.build-modules";
import { server as modulesServer } from "@statewalker/fragment.build-modules/server";
import preview from "@statewalker/fragment.preview";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import files from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const app = await testApplication([
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(build, buildServer),
  withServer(modules, modulesServer),
  preview,
], { owner: "alice" });
await app.run(WriteFile, { uri: "resource://notes/web/.project/manifest.json", text: '{ "name": "web" }' });
await app.run(WriteFile, { uri: "resource://notes/web/index.html", text: "<h1>Hi</h1>\n" });
await app.run(Build, { project: "web" }); // { builds: [{ state: "ok", output: "resource://notes/web/build", … }] }
const tab = new Subscriber("tab", await app.connect());
const { surfaceId } = await app.run(ShowPreview); // "preview-alice"
await tab.until(() => tab.model(surfaceId)?.session);
// tab.model(surfaceId): { name: "web", output: "resource://notes/web/build", built: true, session: "pv-…", … }
```

An application includes it by listing `org.statewalker.preview` in its `Application.fragments`, with `org.statewalker.build` and its builders, and serves PeerShare's session shell on its session origins (`servePage`'s `hosts`). It declares `hosting: { crossOriginIsolated: true }` when what it previews needs shared memory.

## Test

- `tests/app-catalog.ts` and `tests/app.ts`: the fragment's test application, cross-origin isolated: this fragment, `org.statewalker.build-modules` run by `org.statewalker.build`, and what they require, with alice the owner, bob an editor and carol a viewer.
- `tests/preview.test.ts` (Node): a member's preview is theirs alone, of a Project they see, its session stable; editing a file builds it again and the preview's version moves on, the session then answering with the new output; the session answers as the member reads, only from the output folder, with COEP and CORP when isolated; the view's actions run as the member; it is refused to a member the output folder is hidden from, and to an agent; with no Project yet it opens saying so, and shows one after Refresh.
- `tests/client.test.tsx` (jsdom), with a file's own page starting there without the bar: the panel frames a stand-in session whose handler serves the output; Reload; a page with no session origins; nothing built yet.
- `tests/client.test.tsx` also: a built page whose other requests and forms go to the fragment that answers for the project; a page that a fragment answers, asked as the member and loaded again with each version, without sending a form twice.
- `tests/stops.test.ts`: where a breakpoint goes in a module, with a source map and without.
- `tests/contract.test.ts`: its id and commands, and a session's name is a stable DNS label. `tests/l10n.test.ts`: its texts with the sidecar.
- `tests/workerd.test.ts` (under `workerd serve`): a member's preview, the session's answers through the content route as they read it.
- `tests/browser.test.ts` (headless Chromium): a page served cross-origin isolated by the devkit's `servePage` frames PeerShare's real session shell on `ps-pv-test.localhost`, which serves the output, runs its module isolated, tells its console, its errors and the breakpoint it reached, takes new styles in place, shows a rebuilt file at the address it was at, and sends the form of a page that a fragment answers.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.build`](../org.statewalker.build), [`org.statewalker.chat`](../org.statewalker.chat), [`org.statewalker.peershare`](../org.statewalker.peershare), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`org.statewalker.deploy`](../org.statewalker.deploy), [`org.statewalker.developer`](../org.statewalker.developer), [`org.statewalker.scripts`](../org.statewalker.scripts), [`org.statewalker.sites`](../org.statewalker.sites), [`org.statewalker.workers`](../org.statewalker.workers), [`apps/code-studio`](../../apps/code-studio), [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
