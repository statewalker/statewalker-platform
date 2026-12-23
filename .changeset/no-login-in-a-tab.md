---
"@statewalker/core.host": minor
"@statewalker/core.host.browser": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
---

A platform in the browser tab needs no login, and a deployment has no development sign-in.

- The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
- `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
