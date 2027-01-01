// The template shows a full brand (statewalker/statewalker-root#915; ADR rtl-and-white-labelling,
// decision 5): `describe()` gives the page its title, accent, logo, favicon, tokens and fonts, and
// every file the brand names is one of the page's own assets (web/assets/, copied into the build).

import { existsSync } from "node:fs";
import { localHost } from "@statewalker/core.host.node";
import type { Branding } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import { templateApp } from "../application.ts";
import { catalog } from "../catalog.ts";

const RT = "test/template-brand";

test("describe gives the page the template's full brand", async () => {
  const h = localHost(catalog);
  await h.api("runtime", RT, "create", { id: RT, owner: "test", application: templateApp.id });
  const { branding } = (await h.api("runtime", RT, "describe")) as { branding: Branding };
  expect(branding).toEqual(templateApp.branding);
  expect(branding.title).toBe("Template");
  expect(branding.logo).toBeDefined();
  expect(branding.favicon).toBeDefined();
  expect(branding).toMatchObject({ style: "mono", accent: "#0f766e", shape: { control: "6px" } });
  for (const theme of ["light", "dark"] as const)
    expect(Object.keys(branding.tokens?.[theme] ?? {})).toEqual(["sidebar", "sidebar-foreground"]);
  expect(branding.greeting).toHaveProperty("en");
  expect(branding.fonts?.sans).toBeTruthy();
  h.sleep();
});

test("every file the brand names is in web/assets/", () => {
  const b = templateApp.branding as Branding;
  const logos = typeof b.logo === "string" ? [b.logo] : b.logo ? [b.logo.light, b.logo.dark] : [];
  const files = [...logos, b.favicon ?? "", ...(b.fonts?.stylesheets ?? [])];
  for (const file of files) {
    expect(file).toMatch(/^assets\//);
    expect(existsSync(new URL(`../web/${file}`, import.meta.url)), file).toBe(true);
  }
});

test("its MCP server is named after the application, not the platform (statewalker/statewalker-root#917)", async () => {
  const h = localHost(catalog);
  await h.api("runtime", RT, "create", { id: RT, owner: "test", application: templateApp.id });
  const res = await h.fetch(
    new Request(`http://local/runtimes/${RT}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await h.login("test")}`,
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
    name: templateApp.id,
    title: "Template",
    version: templateApp.version,
  });
  h.sleep();
});
