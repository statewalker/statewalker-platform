// The harness's Durable Object classes, as the application's Worker exports them
// (statewalker/statewalker-root#940): system.agents declares them (`bindings.objects`, index.ts)
// by this module and their exports here, and the Worker's build re-exports each under the
// fragment's class name, bound as `OBJECT__SYSTEM_AGENTS__<NAME>`. Each class is statewalker-ai's,
// told that prefix (its BINDING_PREFIX), so it finds the others; its telemetry is off.
// Importing this module installs the embedding host (host.ts `remoteHost`: calls back to the app
// runtime) in the Worker's realm and registers
// the harness's fetch for the fragment's server half. Only the Worker imports it: it needs
// `cloudflare:workers`, which plain Node does not have.
import {
  AgentSession as HarnessAgentSession,
  Database as HarnessDatabase,
  Issuer as HarnessIssuer,
  Profiles as HarnessProfiles,
  User as HarnessUser,
  Workspace as HarnessWorkspace,
  worker as harness,
  installEmbeddingHost,
} from "@statewalker/ai-host-do";
import { registry, remoteHost } from "./host.js";
import { HARNESS_VARS } from "./vars.js";

// biome-ignore lint/suspicious/noExplicitAny: statewalker-ai's classes, each `(ctx, env)`
type Class = new (...args: any[]) => object;

const told = <C extends Class>(Base: C): C =>
  class extends Base {
    // biome-ignore lint/suspicious/noExplicitAny: as its base, `(ctx, env)`
    constructor(...args: any[]) {
      super(args[0], { ...(args[1] as object), ...HARNESS_VARS });
    }
  };

export const Issuer = told(HarnessIssuer as unknown as Class);
export const Workspace = told(HarnessWorkspace as unknown as Class);
export const User = told(HarnessUser as unknown as Class);
export const Profiles = told(HarnessProfiles as unknown as Class);
export const AgentSession = told(HarnessAgentSession as unknown as Class);
export const Database = told(HarnessDatabase as unknown as Class);

installEmbeddingHost(remoteHost);
registry().harness = (request, env) => harness.fetch(request, env as never);
