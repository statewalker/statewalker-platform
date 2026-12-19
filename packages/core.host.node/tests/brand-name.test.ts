// The runtime names itself after its application's brand (statewalker/statewalker-root#917; ADR
// rtl-and-white-labelling, decision 7): its card's title, which host.json lists and the MCP server
// gives as its title, is the brand's title, not the application's internal one; the MCP server's
// name is the application's id, never the platform's.

import { type Application, defineFragment, newCatalog } from "@statewalker/core.kernel";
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
  const h = localHost(
    newCatalog([app], [defineFragment({ id: "com.acme.empty", version: "1.0.0" })]),
  );
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  expect(await h.api("runtime", RT, "card")).toMatchObject({
    title: "Acme",
    app: { id: "com.acme.app", version: "2.1.0" },
  });
  const res = await h.fetch(
    new Request(`http://local/runtimes/${RT}/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${await h.login("alice")}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    }),
  );
  const { result } = (await res.json()) as { result: { serverInfo: unknown } };
  expect(result.serverInfo).toEqual({ name: "com.acme.app", title: "Acme", version: "2.1.0" });
  h.sleep();
});
