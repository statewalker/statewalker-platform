// Each shared Service in a session origin of its own: where sessions live (the loopback's
// `ps-<name>.localhost`, or a deployment's template, never the page's origin), the WebSocket shim
// put first in a Service's pages, and the session shell's rules (shell/policy.ts).

import { expect, test } from "vitest";
import { sessionOrigins, withSocketShim } from "../client/session.js";
import {
  canRegisterService,
  isAllowedParentOrigin,
  isSessionName,
  navigationAllowed,
  randomSessionName,
} from "../client/shell/policy.js";

test("on the loopback, a session is ps-<name>.localhost on the page's port; elsewhere, only a template", () => {
  const local = sessionOrigins(new URL("http://localhost:8795/?app=peershare"));
  expect(local?.("abc")).toBe("http://ps-abc.localhost:8795");
  expect(sessionOrigins(new URL("https://platform.example.org/"))).toBeUndefined();
  const templated = sessionOrigins(
    new URL("https://platform.example.org/"),
    "https://{name}.s.example.org",
  );
  expect(templated?.("abc")).toBe("https://abc.s.example.org");
  const bad = sessionOrigins(
    new URL("https://platform.example.org/"),
    "https://platform.example.org",
  );
  expect(() => bad?.("abc")).toThrow(/\{name\}/);
});

test("session names are one random lowercase label", () => {
  const a = randomSessionName();
  expect(isSessionName(a)).toBe(true);
  expect(a).toMatch(/^[a-z2-7]{26}$/);
  expect(randomSessionName()).not.toBe(a);
});

test("a shell on *.localhost takes a port from a loopback page only, and only its relay page registers", () => {
  expect(isAllowedParentOrigin("http://localhost:8795", "ps-abc.localhost")).toBe(true);
  expect(isAllowedParentOrigin("http://127.0.0.1:8795", "ps-abc.localhost")).toBe(true);
  expect(isAllowedParentOrigin("https://evil.example", "ps-abc.localhost")).toBe(false);
  expect(canRegisterService("http://ps-abc.localhost:8795/relay.html", "app")).toBe(true);
  expect(canRegisterService("http://ps-abc.localhost:8795/index.html", "app")).toBe(false);
  expect(canRegisterService("http://ps-abc.localhost:8795/relay.html", "other")).toBe(false);
  // a navigation with no referrer (typed, pasted) is refused
  expect(navigationAllowed("", "http://ps-abc.localhost:8795")).toBe(false);
  expect(navigationAllowed("http://localhost:8795/", "http://ps-abc.localhost:8795")).toBe(true);
});

test("the WebSocket shim goes first in a Service's HTML pages, and nowhere else", async () => {
  const page = await withSocketShim(
    new Response("<html><head><title>x</title></head></html>", {
      headers: { "content-type": "text/html", "content-length": "40" },
    }),
  );
  expect(await page.text()).toBe(
    '<html><head><script src="/_shell/ws-shim.js"></script><title>x</title></head></html>',
  );
  expect(page.headers.get("content-length")).toBeNull();
  const json = await withSocketShim(Response.json({ a: 1 }));
  expect(await json.json()).toEqual({ a: 1 });
});
