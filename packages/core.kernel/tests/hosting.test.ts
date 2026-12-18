// What an application asks of every host that serves its page (statewalker/statewalker-root#859,
// the projects ADR's decision 14): `crossOriginIsolated`, COOP and COEP on its page, so it may
// use shared WASM memory (Astro's compiler); a frame the page embeds (a session origin) needs
// COEP and CORP of its own.

import { expect, test } from "vitest";
import { type Application, hostingHeaders, hostingOf, newCatalog } from "../src/catalog.js";

const app = (id: string, hosting?: Application["hosting"]): Application => ({
  id,
  version: "1.0.0",
  fragments: [],
  ...(hosting ? { hosting } : {}),
});

test("an application declares its hosting needs; a host serves the union of its catalog's", () => {
  expect(hostingOf(newCatalog([app("a")], []))).toEqual({});
  expect(hostingOf(newCatalog([app("a"), app("b", { crossOriginIsolated: true })], []))).toEqual({
    crossOriginIsolated: true,
  });
});

test("cross-origin isolation is COOP and COEP on the page, COEP and CORP on a frame", () => {
  expect(hostingHeaders({})).toEqual({});
  expect(hostingHeaders({ crossOriginIsolated: true })).toEqual({
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
  });
  expect(hostingHeaders({ crossOriginIsolated: true }, "frame")).toEqual({
    "cross-origin-embedder-policy": "require-corp",
    "cross-origin-resource-policy": "cross-origin",
  });
  expect(hostingHeaders({}, "frame")).toEqual({});
});
