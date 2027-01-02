---
description: "What each build writes, serving a page, hosts and scenarios, and building fragments for run time."
---

# devkit.app.node reference

The detail behind [`@statewalker/devkit.app.node`](../../packages/devkit.app.node/README.md).

## `appBuilder(options)`

| Option | Meaning |
| --- | --- |
| `root` | The application's folder, ending with `/` |
| `catalog` | Its catalog |
| `fragmentFolder(id)` | The folder with that fragment's `index.ts` |
| `vendor` | Files of installed packages that the page loads at run time: `{ from, files, to }` |
| `runtimeRelease` | `{ catalog, specifiers?, servers? }`, for an application that [installs fragments at run time](run-time-loading.md). `servers: true`: fragments with a server part too |
| `installedClients` | `true` lets the page run the [views of installed fragments](run-time-loading.md#views-of-installed-fragments), for the runtime's owner. Off by default |

| Build | Writes |
| --- | --- |
| `buildWorkerd()` | `workerd/worker.js` for workerd and `workerd/worker-node.js` for CellB; with `runtimeRelease`, `workerd/runtime-release.json`, and with its `servers`, `workerd/shared-modules.json` |
| `buildWeb()` | `web/build/`: the page, its styles, the fragments' client halves and assets, the application's `web/assets/`, and the Worker for a browser tab |
| `buildCloudflare(prefix)` | `cloudflare/`: the runtime's Worker and one per fragment with a server part, each with its `wrangler.json`. With `runtimeRelease`, one Worker |

`buildWorkerd` and `buildCloudflare` make what you deploy: people sign in with their key only. The last argument `{ devLogin: true }` (`BuildOptions`) keeps the development sign-in. `runOnHost` and `serve` ask for it, so rebuild before you deploy what they left in `workerd/`.

When fragments declare workflows or Durable Object classes, the build writes a module beside the entry that exports each class by its name. For workflows, the entry must export `workflows`.

The files of the application's folder `shipped/<fragment id>/` go with every build, for the fragments that [declare them](core.sdk.md#shipped-files). In `web/build/shipped/` anyone who can open the page can fetch them, so they hold no secret.

An asset that a fragment declares and does not have, or has and does not declare, stops the build.

## Serving a page: `servePage`

| Option | Meaning |
| --- | --- |
| `root`, `port` | The application's folder, whose `web/` is served, and the port on 127.0.0.1. Port 0 takes a free one |
| `fetch` | Answers the [HTTP API](http-api.md) |
| `connect` | Opens a page's WebSocket on the runtime |
| `hosts` | Other host names with a folder of their own, such as a fragment's isolated frames |
| `hosting` | `hostingOf(catalog)`: the headers for cross-origin isolation, when the application needs it |
| `known` | Whether a request's `authorization` is somebody's. Given, anybody else's body over 1 MB is refused: for a server on the internet |

Nothing outside the served folders can be read.

## Hosts: `./hosts`

A `HostApp` describes the application:

| Field | Meaning |
| --- | --- |
| `root`, `name`, `catalog` | Its folder, name and catalog |
| `buildWorkerd`, `buildWeb`, `buildCloudflare` | Its builds |
| `backends` | Imports the storages it adds |
| `hosts` | Other host names of its page's server |

`runOnHost(app, host, scenario)` builds what the host needs, starts it, runs the scenario and stops it. The scenario gets:

| Field | Meaning |
| --- | --- |
| `host` | Which host this is |
| `api(kind, name, method, …args)` | Calls the runtime |
| `connect(runtime, kind?, token?)` | A page's connection, as the runtime's owner, or as the user of a session `token` (not in the browser). It rejects when the runtime does not let them in. `Subscriber` of `core.host/testing` reads views from it |
| `restart()` | Puts everything to sleep, or restarts the host |
| `mounts` | Storages of this host to try, with a way to check their files |
| `s3` | A bucket to write to, when an S3 server answers at `S3_TEST_ENDPOINT` (`http://127.0.0.1:9000` by default). The bucket is created there |
| `edge` | `fetch` and `login`. Not in the browser |
| `page` | The page, in the browser only |

`wrangler dev` does not continue a workflow after a restart, though Cloudflare does. A scenario on the `cloudflare` host should not restart in the middle of one.

`serve(app, host, port)` serves the page for a person on `node`, `workerd`, `cellb` or `browser`. Its data is kept in the application's `data/` folder.

`serverCommand(app, args)` installs the application on a server, on CellB on Node over its deployment build: `init`, `start`, `invite`, `backup` and `restore`, each on one folder that holds the installation's settings and data. `prepare`, a step after the build, makes the Worker's bundle that CellB loads, in `workerd/prepared/`; without it the first `start` makes it, which takes a large application longer than all the rest of its start. [The Chat's guide](../../apps/chat/server/README.md) uses it. `startServer(app, folder)` is its `start` in this process.

`pageScreenshots(app, shots)` takes one picture per shot, `{ name, query?, viewport?, act? }`, into `tests/screenshots/`. `styleShots(runtime, act)` gives the shots of a page in every named style, light and dark, on a desktop and a phone, for an application that offers the styles.

Helpers for scenarios: `viaFetch`, `devLogin`, `userOf`, `nodeMount`, `s3Target`, `minimalPdf`, `freePort`, `withChromium`, `launchChromium`, `cellbProject`, `authVars`, `serveLocalPage`.

## Fragments for run time

| Function | Makes |
| --- | --- |
| `buildFragmentArchive(folder, { shared, out, release })` | One fragment's archive. With `release`, one that names its commit and has all that a release needs |
| `checkFragmentRelease(folder, dir)` | Nothing: it fails when the archive in `dir` is not what the source gives |
| `readArchive(dir)` | An archive read from its folder, as `uploadArchive` takes it |
| `buildSharedModules(specifiers, { from })` | The platform's modules that archives import |
| `modulesFor(shared, specifiers)` | The part of them that some modules need. Give a loaded Worker no more: each module costs memory |
| `buildRuntimeRelease({ catalog, from, specifiers?, setup? })` | The runtime's own modules, for `runtimeSupervisor`. `setup` is a module its code imports first: the storage backends the application enables. An application's build passes its `src/hosts/backends.ts` when it has one |
| `buildRepositoryArchives(folders, { out? })` | Archives of many fragments at once. `pnpm run archives` uses it for this repository |

## Checking a bundle

`schemaVendorsOf(fragment)` names the schema libraries a fragment uses, and `checkersIn(bundle)` those a bundle carries. A build test compares them, so that a Worker has the ones it needs and no other.
