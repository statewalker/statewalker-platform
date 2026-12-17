// The hello fragment's public contract (statewalker-root#846): the template application's one
// fragment.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.hello";
/** The longest name greeted, in characters. */
export const MAX_NAME = 100;

export interface Greeting {
  name: string;
  at: number;
}

/** The Hello view's object (one per runtime). */
export const HELLO_VIEW = "hello";
export const HELLO_TYPE = `${ID}/hello`;

/** Greets `name` (the world when absent) and counts the greeting. */
export const Greet = commandToken<{ name?: string }, { message: string; count: number }>(
  `${ID}/greet`,
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: { name: { type: "string", description: "Who to greet; the world when absent" } },
      additionalProperties: false,
    } satisfies JsonSchema,
  },
);
/** How many greetings, and the last one. */
export const Greetings = commandToken<
  Record<string, never>,
  { count: number; last: Greeting | null }
>(`${ID}/greetings`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});
/** Opens the Hello view. */
export const ShowHello = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});
