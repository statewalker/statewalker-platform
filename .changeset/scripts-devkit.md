---
"@statewalker/devkit.app.node": minor
"@statewalker/core.ui.view-shadcn": patch
---

Scripts in a project. `HostApp.publicOnly` runs an application's scenario with the network its hosts give by default, public addresses alone. On Cloudflare, `src/hosts/<fragment id>.ts` gives one fragment's Worker what its server part needs of the host, and the main Worker's WebAssembly is uploaded beside it. A fragment's workerd test can import a WebAssembly module (`*.wasm?module`). A new icon, `square-terminal`.
