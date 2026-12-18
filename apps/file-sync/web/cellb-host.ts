// The browser host (?host=browser): CellB in the page's Dedicated Worker runs this application's
// Worker (src/hosts/entry-browser.ts, built beside this file as worker.js). Its OPFS pool and files
// are named "file-sync": two applications on one origin do not share their objects.
//
// On a mesh (statewalker/statewalker-platform#369): when the page names a mesh configuration
// beside the build (`?mesh=<file>.json`, passed on by the page), this worker joins that HTTPeers
// mesh once its Worker answers (system.peers' `./browser`): its Worker's edge is served to the
// mesh's members with their peers attested, and the Worker's file-sync reaches peers through it.
import { serveBrowserHost } from "@statewalker/core.host.browser/worker";
import { type BrowserMeshConfig, joinBrowserMesh } from "@statewalker/system.peers/browser";

const mesh = new URL(self.location.href).searchParams.get("mesh") ?? "";

await serveBrowserHost({
  name: "file-sync",
  ...(/^[A-Za-z0-9_-][A-Za-z0-9._-]*\.json$/.test(mesh)
    ? {
        onStart: async (host) => {
          const res = await fetch(new URL(`./${mesh}`, self.location.href));
          if (!res.ok) throw new Error(`No mesh configuration ${mesh}: ${res.status}`);
          await joinBrowserMesh({ ...host, config: (await res.json()) as BrowserMeshConfig });
        },
      }
    : {}),
});
