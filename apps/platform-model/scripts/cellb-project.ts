// PROTOTYPE: the CellB project folder of the platform's Worker, which the CellB hosts of
// scripts/run.ts (`cellb`, `bun`, `serve cellb`) and scripts/cellb-server.ts load.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hex } from "@statewalker/core.access";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { root } from "./build.ts";

/** The gateway's root key pair for one run (Q2: the Worker holds it, as secret bindings), and the
 * development issuer on (Q1). */
export const authVars = () => {
  const keys = generateKeypair();
  return {
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
  };
};

/** A CellB project folder for this prototype's Worker: wrangler.jsonc with `vars` added (the
 * auth key pair always), `main` the Worker scripts/build.ts bundles for CellB
 * (workerd/worker-node.js), by its absolute path, so the folder may be anywhere (CellB reads the
 * config from the folder). The key pair is written once: every process that loads the folder
 * signs and checks tokens with it. */
export function cellbProject(folder: string, vars: Record<string, string> = {}): string {
  mkdirSync(folder, { recursive: true });
  const config = JSON.parse(
    readFileSync(`${root}wrangler.jsonc`, "utf8").replace(/^\s*\/\/.*$/gm, ""),
  );
  writeFileSync(
    `${folder}/wrangler.json`,
    JSON.stringify({
      ...config,
      main: `${root}workerd/worker-node.js`,
      vars: { ...config.vars, ...authVars(), ...vars },
    }),
  );
  return folder;
}
