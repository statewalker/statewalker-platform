// The hello fragment's public contract: its id, its commands and its view (the template's
// fragment, statewalker/statewalker-root#763). Copy it to start a fragment: every key is built from
// `ID`, `<id>/<local>` in kebab-case.

import { adapterToken, changeToken, commandToken, type JsonSchema } from "@statewalker/core.kernel";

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

/** The longest wait of a greeting later, in seconds. */
export const MAX_WAIT = 3600;

/** A greeting job's status, as its Workflow's instance has it, with its greeting once done. */
export interface GreetingJobStatus {
  status: string;
  output?: { message: string; count: number };
  error?: unknown;
}

/** Greets `name` later, as a job of the caller's (statewalker/statewalker-root#879, #880): the
 * fragment's Workflow "greet-later" waits `seconds`, then greets once. Answers with the job's id at
 * once; system.jobs lists, follows and cancels it. */
export const GreetLater = commandToken<{ name: string; seconds: number }, { job: string }>(
  `${ID}/greet-later`,
  {
    expose: ["agent", "mcp"],
    input: {
      type: "object",
      properties: {
        name,
        seconds: { type: "number", description: "How long to wait first (1 to 3600 seconds)" },
      },
      required: ["name", "seconds"],
      additionalProperties: false,
    },
  },
);

/** A greeting job's status: its Workflow instance's, and its greeting once complete. */
export const GreetingJob = commandToken<{ job: string }, GreetingJobStatus>(`${ID}/greeting-job`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: { job: { type: "string", description: "The job's id, as greet-later gave it" } },
    required: ["job"],
    additionalProperties: false,
  },
});

/** Opens the Hello view. */
export const ShowHello = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

/** The Hello view's object (one per runtime) and its type. */
export const HELLO_VIEW = "hello";
export const HELLO_TYPE = `${ID}/hello`;

/** The greetings as other fragments and the Hello view reach them: the only part of the runtime
 * half that knows the server half. Every change it makes, or hears of, it announces as
 * `GreetingsChanged`. */
export interface GreeterApi {
  greetings(): Promise<Greetings>;
  /** Counts a greeting of `name`; the new count. */
  greet(name: string): Promise<number>;
}
export const Greeter = adapterToken<GreeterApi>(`${ID}/greeter`);

/** The greetings changed: a greeting counted, by a command or by a greeting later's Workflow. */
export const GreetingsChanged = changeToken<{ count: number; last: string }>(
  `${ID}/greetings-changed`,
);
