// SPIKE (statewalker/statewalker-root#1062): EmDash as cellb.dev's examples/emdash builds it, declared.
// The folder the host is given is that example's, built (`pnpm build`).

import type { ExternalApplication } from "@statewalker/core.sdk";

export const emdash: ExternalApplication = {
  source: {
    repository: "https://github.com/statewalker/cellb.dev",
    revision: "94631a8",
    license: "MIT",
  },
  workers: {
    site: {
      // Astro's output, not examples/emdash/wrangler.jsonc: only it has the sessions' KV, the
      // assets and the Images binding, which the build adds
      config: "dist/server/wrangler.json",
      values: {
        EMDASH_SITE_URL: { origin: "url" },
        // encrypts plugins' secrets in D1; EmDash refuses a key without this prefix
        EMDASH_ENCRYPTION_KEY: { generated: "encryption", prefix: "emdash_enc_v1_" },
        EMDASH_OAUTH_GITHUB_CLIENT_ID: { secret: "githubClientId", optional: "GitHub sign-in" },
        EMDASH_OAUTH_GITHUB_CLIENT_SECRET: {
          secret: "githubClientSecret",
          optional: "GitHub sign-in",
        },
      },
      optional: { IMAGES: "resized images" },
    },
  },
  ingress: "site",
  origin: {},
  frames: {
    admin: {
      path: "/_emdash/admin",
      sandbox: "allow-scripts allow-same-origin allow-forms allow-popups allow-modals",
      // its sign-in is a passkey
      allow: "publickey-credentials-get; publickey-credentials-create",
      ancestors: "blocked",
    },
  },
  health: "/_emdash/api/setup/status",
};
