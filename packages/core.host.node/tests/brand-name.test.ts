// The runtime names itself after its application's brand (statewalker/statewalker-root#917; ADR
// rtl-and-white-labelling, decision 7): its card's title, which host.json lists and the MCP server
// gives as its title, is the brand's title, not the application's internal one; the MCP server's
// name is the application's id, never the platform's.

import { type Application, defineFragment, newCatalog } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const app: Application = {
  id: "com.acme.app",
  version: "2.1.0",
  title: "acme-internal",
  fragments: ["com.acme.empty"],
  branding: { title: "Acme", accent: "#0f766e" },
};
const RT = "alice/acme";

test("the card and the MCP server carry the brand's title, the application's id and version", async () => {
  const h = localHost(newCatalog([app], [defineFragment({ id: "com.acme.empty" })]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  expect(await h.api("runtime", RT, "card")).toMatchObject({
    title: "Acme",
    app: { id: "com.acme.app", version: "2.1.0" },
  });
  // how its page is arranged is told only where the application says it (statewalker-root#1212)
  expect(await h.api("runtime", RT, "describe")).not.toHaveProperty("frame");
  const res = await h.fetch(
    new Request(`http://local/runtimes/${RT}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await h.login("alice")}`,
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "server/discover",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
  );
  const { result } = (await res.json()) as { result: { _meta: Record<string, unknown> } };
  // MCP 2026-07-28: every result names its server in `_meta` (statewalker/statewalker-root#921)
  expect(result._meta["io.modelcontextprotocol/serverInfo"]).toEqual({
    name: "com.acme.app",
    title: "Acme",
    version: "2.1.0",
  });
  h.sleep();
});

test("a page learns how the application arranges it, and its greeting", async () => {
  const greeting = { en: "Hello", fr: "Bonjour" };
  const assistant: Application = {
    ...app,
    frame: "assistant",
    branding: { title: "Acme", accent: "#0f766e", greeting },
  };
  const h = localHost(newCatalog([assistant], [defineFragment({ id: "com.acme.empty" })]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  expect(await h.api("runtime", RT, "describe")).toMatchObject({
    frame: "assistant",
    branding: { greeting },
  });
  h.sleep();
});
