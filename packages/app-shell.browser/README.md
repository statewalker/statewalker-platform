# @statewalker/app-shell.browser

An application's start in the page, shared by the apps (statewalker/statewalker-root#623): the boot
of the kernel with the core fragments and the app's baseline, the fragments' server halves where
the launch configuration runs them, and CellB's ServiceWorker and shard worker for the launch
configuration `browser`. Private, TypeScript sources: the app's build bundles them.

```ts
import { startApp } from "@statewalker/app-shell.browser/start";
import application from "../application.json" with { type: "json" };
import platform from "../platform.json" with { type: "json" };

const { platform: booted } = await startApp({ application, platform, locale: navigator.language });
```

`startApp(options)` reads `launch.json` (`window.launch`), boots (`window.platform`) and serves the
HTTP and MCP endpoints the host relays to the page. Its options are `boot`'s (`BootOptions`): what
differs between apps is an option, not a copy of the boot:

- `application`, `platform`: the app's definitions; a baseline entry is a fragment id (the
  catalog's own archive of it) or `{ "id", "range" }` (the highest version of the catalog,
  `archives/index.json`, inside the semver range: kernel-legacy.core's `pickArchive`), whose root files
  the boot fetches from the archive's folder and installs, and whose code loads from there
  (statewalker/statewalker-root#628);
- `locale`, `defaultLocale`, `rememberLocale`: the interface language;
- `attended` (system.security's attended mode), `agents` (`false`, or the model and whether
  agents get surfaces), `tasks`;
- `awaitServerHalf`, `requireBaseline`: whether a fragment's activation waits for its server half,
  and whether a baseline fragment missing from the catalog fails the start;
- `withServers(halves)`: more options that need the server halves (a model proxy that makes sure
  its server half runs before each call);
- `endpoints: false`: no relayed endpoints.

apps/notes, which places fragments on other hosts, calls `boot` itself with the same modules.

## Modules

- `start`: `startApp`, `serverHalves`, `within`.
- `boot`: `boot`, `archiveRoots`, `catalogRoots`, `ownSecretScope`, the `Platform` it returns.
- `fragment-servers`: the launch configuration (`readLaunchConfig`) and CellB's pool in the page
  (`startFragmentServers`).
- `fragments-sw`, `fragment-shard`: the ServiceWorker and the shard worker `app-shell build`
  bundles; the ServiceWorker reports the platform version the build defines.
- `endpoints`, `server-secrets`, `app-points`, `tab-signals`, `archive-choice`: the relayed
  endpoints, the secrets sent to a server host, the app's extension points, the signals between
  tabs, and the archive the profile records for each fragment.
