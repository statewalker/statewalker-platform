// SPIKE (statewalker/statewalker-root#1066): matrix-workers as cellb.dev's apps/matrix packages it,
// declared. The folder the host is given is that app's, built (`cellb build`, dist/cellb): its own
// `main` applies the D1 schema that upstream leaves to a person.

import type { ApplicationValue, ExternalApplication } from "@statewalker/core.sdk";

const calls = (secret: string): ApplicationValue => ({ secret, optional: "calls" });
const turn = (secret: string): ApplicationValue => ({ secret, optional: "calls across networks" });

export const matrix: ExternalApplication = {
  source: {
    repository: "https://github.com/statewalker/cellb.dev",
    revision: "94631a8",
    license: "MIT",
  },
  workers: {
    homeserver: {
      config: "dist/cellb/wrangler.json",
      values: {
        // part of every user's and room's id: it can never change once someone registered
        SERVER_NAME: { origin: "host" },
        // encrypts sign-in providers' secrets in D1; decoded with `atob`, so not base64url
        OIDC_ENCRYPTION_KEY: { generated: "oidc", bytes: 32, encoding: "base64" },
        CALLS_APP_ID: calls("callsAppId"),
        CALLS_APP_SECRET: calls("callsAppSecret"),
        TURN_KEY_ID: turn("turnKeyId"),
        TURN_API_TOKEN: turn("turnApiToken"),
      },
    },
  },
  ingress: "homeserver",
  origin: {},
  frames: {
    admin: {
      path: "/admin",
      // its actions ask with confirm(); it keeps its session in localStorage
      sandbox: "allow-scripts allow-same-origin allow-forms allow-modals",
      ancestors: "blocked",
    },
  },
  health: "/_matrix/client/versions",
};
