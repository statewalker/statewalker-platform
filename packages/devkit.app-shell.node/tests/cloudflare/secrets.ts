// The deployment's secrets, made once into secrets.json (gitignored, mode 0600): the gateway's key
// pair and MEASURE_KEY, without which the Worker answers nothing. `wrangler deploy --secrets-file`
// uploads them; measure.ts reads its key there.
//   node tests/cloudflare/secrets.ts
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { authVars } from "@statewalker/devkit.app-shell.node/hosts";

const file = new URL("./secrets.json", import.meta.url).pathname;
if (!existsSync(file)) {
  const { AUTH_PUBLIC_KEY, AUTH_SECRET_KEY } = authVars();
  const secrets = {
    AUTH_PUBLIC_KEY,
    AUTH_SECRET_KEY,
    MEASURE_KEY: randomBytes(32).toString("hex"),
  };
  writeFileSync(file, `${JSON.stringify(secrets, null, 2)}\n`, { mode: 0o600 });
}
