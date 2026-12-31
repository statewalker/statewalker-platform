// What the exported Worker imports beside its own code.

declare module "cloudflare:workers" {
  import type { InstanceStorage } from "@statewalker/core.sdk/files";

  export interface ObjectState {
    storage: InstanceStorage & {
      get<T>(key: string): Promise<T | undefined>;
      put(key: string, value: unknown): Promise<void>;
      setAlarm(at: number): Promise<void>;
      getAlarm(): Promise<number | null>;
      deleteAlarm(): Promise<void>;
    };
  }
  export class DurableObject<Env> {
    protected ctx: ObjectState;
    protected env: Env;
    constructor(ctx: ObjectState, env: Env);
  }
}

// (an ambient module names no type of a file)
declare module "*context.js" {
  type Answer = { value: unknown } | { refused: string };

  export function contextOf(
    calls: Record<"data" | "platform", (ask: never) => Promise<Answer>>,
    given: { values: Record<string, string>; withheld: string[] },
  ): unknown;
  export function responseOf(
    value: unknown,
    file: string,
  ): Promise<{
    response: { status: number; headers: [name: string, value: string][]; body: Uint8Array };
  }>;
  export function madeOf(value: unknown, file: string): Promise<{ made: Uint8Array }>;
}
declare module "*scripts.js" {
  export const scripts: Record<string, () => Promise<{ default?: unknown }>>;
}
declare module "*app.js" {
  const app: unknown;
  export default app;
}
