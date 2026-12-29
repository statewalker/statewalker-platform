// What a loaded Worker reaches of the network through its host (statewalker-platform#419).

import { expect, test } from "vitest";
import { registryOnly } from "../src/registry.js";

/** `registryOnly` over a network that answers `answer`, and the URLs asked of it. */
function network(answer = () => new Response("a package")) {
  const asked: string[] = [];
  const registry = registryOnly((async (input, init) => {
    expect(init).toEqual({ redirect: "manual" });
    asked.push(String(input));
    return answer();
  }) as typeof fetch);
  return { asked, registry };
}

test("the npm registry is read", async () => {
  const { asked, registry } = network();
  const res = await registry("https://registry.npmjs.org/@scope%2Fpkg?x=1");
  expect(await res.text()).toBe("a package");
  expect(asked).toEqual(["https://registry.npmjs.org/@scope%2Fpkg?x=1"]);
});

test.each([
  "http://127.0.0.1:8787/auth/dev-login",
  "http://localhost/",
  "http://registry.npmjs.org/astro",
  "https://registry.npmjs.org:8443/astro",
  "https://registry.npmjs.org.evil.test/astro",
  "https://registry.npmjs.org@10.0.0.1/astro",
  "data:text/plain,hi",
])("%s is refused, and nothing is fetched", async (url) => {
  const { asked, registry } = network();
  await expect(registry(url)).rejects.toThrow(/npm registry only/);
  expect(asked).toEqual([]);
});

test("a redirect is not followed, and where it leads is not told", async () => {
  const { registry } = network(
    () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } }),
  );
  const res = await registry("https://registry.npmjs.org/astro");
  expect(res.status).toBe(502);
  expect(res.headers.get("location")).toBeNull();
});
