// SPIKE (statewalker/statewalker-root#1065): the CamelRun fragment's public contract. CamelRun
// (https://github.com/qaml-ai/run), a self-hosted API that runs agents, is the external
// application the fragment declares. It has no pages, so the fragment is all the workbench shows of
// it: its state, start and stop, and its agents, asked with a key the fragment never holds.

import type { ApplicationStatus } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.camelrun";
const { command, adapter, change, viewObject } = declare(ID);

/** The CamelRun view's component (the client half's). */
export const CAMELRUN_PANEL = "CamelRunPanel";
export const CamelRunView = viewObject("camelrun");

const State = s.object({
  state: s.string({ description: "stopped, starting, running or failed" }),
  origin: s.string({ description: "The API's address" }),
});

export const ShowCamelRun = command("show", {
  title: "CamelRun",
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The CamelRun view's id" }) }),
});
export const CamelRunStatus = command("status", {
  title: "CamelRun status",
  access: "read",
  input: {},
  output: State,
});
export const StartCamelRun = command("start", {
  title: "Start CamelRun",
  access: "admin",
  input: {},
  output: State,
});
export const StopCamelRun = command("stop", {
  title: "Stop CamelRun",
  access: "admin",
  input: {},
  output: State,
});
export const AskCamelRun = command("ask", {
  title: "Ask a CamelRun agent",
  access: "write",
  input: {
    agent: s.string({ description: "The agent's name; made the first time it is asked" }),
    prompt: s.string(),
  },
  output: s.object({ answer: s.string() }),
});

/** One run of an agent (CamelRun's run records do not give the prompt back). */
export interface CamelRunTurn {
  status: string;
  answer: string;
}
/** The application as the commands and the view reach it. Undefined status: this host runs no
 * external applications. */
export interface CamelRunApi {
  status(): Promise<ApplicationStatus | null>;
  start(): Promise<ApplicationStatus | null>;
  stop(): Promise<ApplicationStatus | null>;
  ask(agent: string, prompt: string): Promise<string>;
  history(agent: string): Promise<CamelRunTurn[]>;
}
export const CamelRun = adapter<CamelRunApi>("camelrun");

/** The application's state changed through the fragment, or one of its agents answered. */
export const CamelRunChanged = change<{ state?: string; agent?: string }>("changed");
