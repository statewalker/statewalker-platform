// SPIKE (statewalker/statewalker-root#1062): the EmDash fragment's public contract. EmDash
// (https://github.com/emdash-cms/emdash) is the external application the fragment declares; the
// fragment is its manager: its state, start and stop, its owner's secrets, and its admin in a frame.

import type { ApplicationStatus } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.emdash";
const { command, adapter, change, viewObject } = declare(ID);

/** The EmDash view's component (the client half's). */
export const EMDASH_PANEL = "EmDashPanel";
export const EmDashView = viewObject("emdash");

const State = s.object({
  state: s.string({ description: "stopped, starting, running or failed" }),
  origin: s.string({ description: "The site's address" }),
});

export const ShowEmDash = command("show", {
  title: "EmDash",
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The EmDash view's id" }) }),
});
export const EmDashStatus = command("status", {
  title: "EmDash status",
  access: "read",
  input: {},
  output: State,
});
export const StartEmDash = command("start", {
  title: "Start EmDash",
  access: "admin",
  input: {},
  output: State,
});
export const StopEmDash = command("stop", {
  title: "Stop EmDash",
  access: "admin",
  input: {},
  output: State,
});
/** Gives EmDash one of its owner's secrets; empty takes it back. Never exposed to agents. */
export const SetEmDashSecret = command("set-secret", {
  title: "Set an EmDash secret",
  access: "admin",
  input: { name: s.string(), value: s.string() },
  output: State,
});

/** The application as the commands and the view reach it. Undefined status: this host runs no
 * external applications. */
export interface EmDashApi {
  status(): Promise<ApplicationStatus | null>;
  start(): Promise<ApplicationStatus | null>;
  stop(): Promise<ApplicationStatus | null>;
  secret(name: string, value: string): Promise<ApplicationStatus | null>;
}
export const EmDash = adapter<EmDashApi>("emdash");

/** The application's state changed through the fragment. */
export const EmDashChanged = change<{ state: string }>("changed");
