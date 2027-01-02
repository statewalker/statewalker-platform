// The gateway of the runtime half to the server part, this package's own: another fragment uses
// the commands (api.ts), which keep a server's key in the vault.

import type { Failed } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { type Answer, ID } from "./api.js";
import type { KeptConnection } from "./connections.js";
import type { OutsideTool } from "./tool-schema.js";

/** A server as it is kept. `user`: the member it is for, everyone when absent. */
export interface KeptServer {
  /** Random, never used again: its key's place in the vault is by it. */
  id: string;
  name: string;
  /** Its part of its tools' commands' ids. */
  slug: string;
  address: string;
  user?: string;
  keyed: boolean;
  header?: string;
  tools: OutsideTool[];
  left: number;
  /** What agents have of it; absent: all its tools. */
  connections?: KeptConnection[];
}

/** The secret a call goes with, given for that call alone. */
export interface Key {
  key?: string;
}
export interface Listing extends Key {
  name: string;
  address: string;
  header?: string;
}
export interface ToolCall {
  id: string;
  /** The connection it goes by: none for a server that has none. */
  connection?: string;
  /** The tool's `key`. */
  tool: string;
  args: Record<string, unknown>;
}

type Unreached = Failed<"address" | "no-answer", { reason: string }>;
type OwnerOnly = Failed<"owner-only", Record<string, never>>;
/** No such server of the caller's, or one that is the owner's to change. */
type NotTheirs = Failed<"not-found", { id: string }> | OwnerOnly;
type NoConnection = Failed<"no-connection", { id: string }>;
type TooMany = Failed<"too-many", { most: number }>;

export interface ServersApi {
  /** Those for everyone and the caller's own; every one, for the runtime itself. */
  list(): Promise<KeptServer[]>;
  /** The tools of a server that is not kept yet, and its address as it will be. */
  look(way: Listing): Promise<{ address: string; tools: OutsideTool[]; left: number } | Unreached>;
  add(
    server: Omit<KeptServer, "slug">,
  ): Promise<KeptServer | Failed<"too-many", { most: number }> | OwnerOnly>;
  refresh(id: string, key: Key): Promise<KeptServer | Unreached | NotTheirs>;
  remove(id: string): Promise<KeptServer | NotTheirs>;
  /** One that was removed within a day, and had no key. */
  restore(id: string): Promise<KeptServer | Failed<"too-many", { most: number }> | NotTheirs>;
  /** Makes a connection of a server, or puts one in the place of that with its id. */
  connect(
    id: string,
    connection: Omit<KeptConnection, "slug" | "removed">,
    /** One that is there already. */
    change: boolean,
  ): Promise<KeptServer | NotTheirs | NoConnection | TooMany>;
  disconnect(id: string, connection: string): Promise<KeptServer | NotTheirs | NoConnection>;
  /** One that was removed within a day. */
  reconnect(
    id: string,
    connection: string,
  ): Promise<KeptServer | NotTheirs | NoConnection | TooMany>;
  call(
    call: ToolCall,
    key: Key,
  ): Promise<
    Answer | Failed<"no-answer", { reason: string }> | Failed<"hidden", Record<string, never>>
  >;
}
export const Servers = declare(ID).adapter<ServersApi>("servers");
