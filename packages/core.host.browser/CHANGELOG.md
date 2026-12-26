# @statewalker/core.host.browser

## 0.1.0

### Minor Changes

- 5723ec7: They run on CellB 0.31.2, which closes a host while its objects write with no error, so the platform's patch of CellB 0.30 is gone.
  
  - Data a host kept with CellB 0.30 opens as before and stays in its storage format; CellB logs one warning that this format is deprecated. New data is kept in workerd's format.
  - There is no way back in place: CellB 0.30 fails on data that 0.31 opened once. Keep a copy of a server's data before updating it.
  - A Worker's modules see workerd's `import.meta`: before the compatibility date 2026-11-17 it has no `url`.
  - An application's own server, and the browser host, reach models and services on this machine and its network, as before: CellB 0.31 allows public addresses only by default.
  - A Worker in a browser finds the origin's private file system through `core.host.browser`: its `navigator` is workerd's now, which has no `storage`.
- aae07d5: First release of the platform's packages on npm (statewalker/statewalker-root#952): the core packages (`core.sdk`, `core.host` and its three hosts, `core.shell.browser`, `core.ui.view-shadcn`), the application builder for Node (`devkit.app.node`) and the `system.*` fragments, enough for an application to build and boot from npm.
- 54c136f: A platform in the browser tab needs no login, and a deployment has no development sign-in.
  
  - The tab's worker signs its own page in (`POST /auth/local`, answered by `serveBrowserHost` and never by the application's Worker). It no longer sets `AUTH_DEV`.
  - `buildWorkerd()` and `buildCloudflare()` leave `POST /auth/dev-login` out of the Worker, so `AUTH_DEV` opens nothing there. `{ devLogin: true }` keeps it: `runOnHost` and `serve` build with it. A deployment that relied on `AUTH_DEV` gets invite links instead (`statewalker-invite`).
- f53d52a: An application can ship files for a fragment's server part, such as a model's tables: they are in its folder `shipped/<fragment id>/`, the builds take them to every host, and a fragment that declares `bindings: { shipped: true }` reads its own with `ctx.shipped.read(file, range?)`.

### Patch Changes

- Updated dependencies [e22d5d6]
- Updated dependencies [3c1419c]
- Updated dependencies [6f04cf7]
- Updated dependencies [1c1019d]
- Updated dependencies [406e42d]
- Updated dependencies [d9eca5b]
- Updated dependencies [9e99dc2]
- Updated dependencies [a392c9d]
- Updated dependencies [4eb4072]
- Updated dependencies [2644e21]
- Updated dependencies [aae07d5]
- Updated dependencies [c9df45d]
- Updated dependencies [75919ce]
- Updated dependencies [6b517ba]
- Updated dependencies [a21c2b1]
- Updated dependencies [2d3f975]
- Updated dependencies [b5dad27]
- Updated dependencies [297444f]
- Updated dependencies [70cf1f6]
- Updated dependencies [c77dda1]
- Updated dependencies [020efa4]
- Updated dependencies [54c136f]
- Updated dependencies [2046585]
- Updated dependencies [41c9fb1]
- Updated dependencies [78b2326]
- Updated dependencies [0c50753]
- Updated dependencies [3a70700]
- Updated dependencies [315dd96]
- Updated dependencies [6342ebe]
- Updated dependencies [36505e5]
- Updated dependencies [56dd0c8]
- Updated dependencies [6af4e94]
- Updated dependencies [9fdb4af]
- Updated dependencies [447ada6]
- Updated dependencies [5df17aa]
- Updated dependencies [5a414ad]
- Updated dependencies [f53d52a]
- Updated dependencies [0322780]
- Updated dependencies [ded7ce3]
- Updated dependencies [297444f]
- Updated dependencies [e76cd4f]
- Updated dependencies [06b3ece]
- Updated dependencies [fbf0c3b]
- Updated dependencies [447d8b1]
- Updated dependencies [6b199ad]
- Updated dependencies [89a7782]
- Updated dependencies [6b9901d]
- Updated dependencies [ff959f3]
- Updated dependencies [7f1f769]
  - @statewalker/core.sdk@0.1.0
  - @statewalker/core.host@0.1.0
