# @statewalker/fragment.preview

The fragment `org.statewalker.preview`: a project's build output served on a session origin of its own, reusing PeerShare's session shell, and framed in a member's preview view that reloads when a build writes it (statewalker/statewalker-root#859, the projects ADR's decisions 11 and 14).

## Provides

- The preview view: `show` (`{ project? }`, a project's name or folder URI, the first the caller sees by default) opens the caller's (`previewView(user)`, with `params.user`, type `org.statewalker.preview/preview`), refused (404) to a caller who may not read its output folder, and (403) to an agent, which has no page; filled as them: the projects they see, the shown project's output folder (`outputFolder`, the build fragment's rule), whether it holds anything they read (`built`), and its session's name (`sessionName(user, project)`, `pv-<hash>`, stable). When the change stream touches the output folder, its `version` moves on and the panel reloads the frame. Its actions (`refresh`, `project`, `build`) run as the member. Menu: View › Preview.
- A client half (`client/client.tsx`): the component `PreviewPanel` (a project picker, Reload, Build, Open in a new tab, drawn with the shadcn kit: Select, Button, Badge, Alert) around a frame of the session origin. The origin is PeerShare's session shell (`@statewalker/fragment.peershare/session`): on the loopback `ps-<name>.localhost` on the page's port, elsewhere the deployment's template. The page frames its relay and answers every request of it with `serveOutput` (`client/serve.ts`): the path read from the output folder through the content route as the page's member (what they may not read is a 404), typed by its extension, `/` and folders their `index.html`, a name with no extension a page, nothing outside the folder. On a cross-origin isolated page (the application's `hosting.crossOriginIsolated`) every answer carries COEP and CORP and the frame is allowed `cross-origin-isolated`, so the previewed page is isolated too (Astro's shared WASM memory). A page with no session origin says nothing can be previewed: the page's own origin is never a fallback.
- Its texts are the view's `labels` (`src/texts.ts`), translated by the sidecar `org.statewalker.preview.l10n` (de, fr, ru), as is its menu.

## Requires

- `@statewalker/system.files` (`ProjectFiles`, `ProjectChanges`, `StatFile`), `@statewalker/core.kernel` (`Projects`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`: the tokens in its `requires`. `@statewalker/fragment.build/api` (`outputFolder`, `Build`).
- For the client half: `@statewalker/fragment.peershare/session` (the session shell; the page's host serves it on the session origins, as for PeerShare), `@statewalker/core.workbench.view-shadcn`, `@statewalker/ui.view.shadcn`, React.

## Use

An application lists it with `org.statewalker.build` and its builders, and serves PeerShare's session shell on its session origins (`servePage`'s `hosts`). It declares `hosting: { crossOriginIsolated: true }` when what it previews needs shared memory.

## Test

`tests/app.ts` is the fragment's test application (host-free catalog in `tests/app-catalog.ts`, cross-origin isolated): this fragment, `org.statewalker.build-modules` run by `org.statewalker.build`, and what they require. `tests/preview.test.ts`: a member's preview, theirs alone, its session stable; editing a file builds it again and the preview's version moves on, the session's answer then the new output (the acceptance criterion); answers as the member reads, only from the output folder, COEP and CORP when isolated; its actions as the member; refused to a viewer the output folder is hidden from (and the session's reads with it), and to an agent. `tests/client.test.tsx` (jsdom): the panel frames a stand-in session whose handler serves the output; Reload; no session origins; nothing built. `tests/contract.test.ts`, `tests/l10n.test.ts`. Hosts: `tests/workerd.test.ts` under `workerd serve`, the session's answers through the content route as a member; `tests/browser.test.ts` in a headless Chromium: a page served cross-origin isolated by the devkit's `servePage` frames PeerShare's real session shell on `ps-pv-test.localhost`, which serves the output, runs its module isolated, and shows a rebuilt file after a reload. `pnpm test`.
