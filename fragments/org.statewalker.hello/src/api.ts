// The hello fragment's public contract: its id, its commands and its view (the template's
// fragment, statewalker/statewalker-root#763). Copy it to start a fragment: every key is built from
// `ID`, `<id>/<local>` in kebab-case.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.hello";

/** The longest name greeted, in characters. */
export const MAX_NAME = 100;

/** How many greetings, and the last name greeted. */
export interface Greetings {
  count: number;
  last: string | null;
}

/** Its length (1 to MAX_NAME) is checked by the command: the kernel's schema has no lengths. */
const name: JsonSchema = { type: "string", description: "Who to greet (1 to 100 characters)" };

/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
export const Greet = commandToken<{ name: string }, { message: string; count: number }>(
  `${ID}/greet`,
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: { name },
      required: ["name"],
      additionalProperties: false,
    },
  },
);

/** The count of greetings and the last name, kept by the server half. */
export const CountGreetings = commandToken<Record<string, never>, Greetings>(`${ID}/greetings`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: { type: "object", properties: {}, additionalProperties: false },
});

/** Opens the Hello view. */
export const ShowHello = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

/** The Hello view's object (one per runtime) and its type. */
export const HELLO_VIEW = "hello";
export const HELLO_TYPE = `${ID}/hello`;
