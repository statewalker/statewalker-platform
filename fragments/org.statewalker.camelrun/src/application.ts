// SPIKE (statewalker/statewalker-root#1065): CamelRun as its own self-host build makes it, declared.
// The folder the host is given is a checkout of `source` with `v2/dist/self-host` built.

import type { ExternalApplication } from "@statewalker/core.sdk";

export const camelrun: ExternalApplication = {
  source: {
    repository: "https://github.com/qaml-ai/run",
    revision: "d781d273a680089336f0313880bb8614bf7fb1f3",
    license: "MIT",
  },
  workers: {
    api: {
      // its configuration for celld names its sources; its bundle is elsewhere
      config: "v2/self-host/wrangler.celld.jsonc",
      main: "v2/dist/self-host/index.js",
      values: {
        ADMIN_SECRET: { generated: "admin" },
        // what it stored (its tenants' provider keys) opens again only with the same one
        VAULT_SECRET: { generated: "vault" },
        TOOL_IDENTITY_PRIVATE_JWK: { generated: "tool-identity", as: "ed25519-jwk" },
        TOOL_IDENTITY_ISSUER: { origin: "url", path: "/v2" },
        BRAVE_SEARCH_API_KEY: { secret: "braveSearchKey", optional: "web search" },
      },
      optional: {
        CAMELFS_CONTAINER_DO: "bash",
        enhanced_error_serialization: "error details between its Workers",
      },
    },
  },
  ingress: "api",
  origin: {},
  credentials: {
    // creates tenants
    admin: { header: "x-admin-key", value: { generated: "admin" } },
    // the workbench's own tenant, whose key CamelRun issues
    tenant: { header: "authorization", prefix: "Bearer ", value: { kept: "tenantKey" } },
  },
  health: "/v2/health",
};
