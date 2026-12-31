// @vitest-environment node
// The browser host's worker URL (statewalker/statewalker-platform#369): what the page's address
// passes on to the tab's worker. `?debug=1` turns the debug routes on; `?mesh=<file>.json` names
// the mesh configuration beside the build, which the worker reads (system.peers' `./browser`),
// and nothing else: no other origin, no path out of the build.

import { expect, test } from "vitest";
import { workerUrl } from "../../src/connection/worker-url.js";

const base = new URL("http://127.0.0.1:8790/build/");
const url = (query: string) => workerUrl(base, new URLSearchParams(query)).toString();

test("the worker is cellb-host.js beside the build; debug passes on", () => {
  expect(url("")).toBe("http://127.0.0.1:8790/build/cellb-host.js");
  expect(url("debug=1")).toBe("http://127.0.0.1:8790/build/cellb-host.js?debug=1");
  expect(url("host=browser")).toBe("http://127.0.0.1:8790/build/cellb-host.js?host=browser");
  expect(url("debug=yes")).toBe("http://127.0.0.1:8790/build/cellb-host.js");
});

test("a mesh configuration passes on only as a .json file beside the build", () => {
  expect(url("mesh=mesh-alice.json")).toBe(
    "http://127.0.0.1:8790/build/cellb-host.js?mesh=mesh-alice.json",
  );
  for (const bad of [
    "mesh=https://evil.example/m.json",
    "mesh=//evil.example/m.json",
    "mesh=../m.json",
    "mesh=a/m.json",
    "mesh=m.js",
    "mesh=",
  ])
    expect(url(bad), bad).toBe("http://127.0.0.1:8790/build/cellb-host.js");
});
