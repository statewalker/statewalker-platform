// The hello fragment's public contract, in the declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#961): its id, its commands with their input, output and errors (in
// Valibot), its adapter, its change and its view. It imports only declaration functions and, at
// build time, Valibot (point 11): scripts/build-api.ts evaluates it into api.json.

import { adapterToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";
import { changeToken, commandToken } from "../../../shim/index.ts";

export const ID = "org.statewalker.hello";

/** The longest name greeted, in characters, and the longest wait of a greeting later, in s. */
export const MAX_NAME = 100;
export const MAX_WAIT = 3600;

const Name = v.pipe(
  v.string(),
  v.regex(/\S/),
  v.maxLength(MAX_NAME),
  v.description(`Who to greet (1 to ${MAX_NAME} characters)`),
);
const Count = v.pipe(v.number(), v.integer(), v.minValue(0));
const Greeting = v.object({ message: v.string(), count: Count });
const Greetings = v.object({ count: Count, last: v.nullable(v.string()) });
const Status = v.object({
  status: v.string(),
  output: v.optional(Greeting),
  error: v.optional(v.unknown()),
});

export type Greetings = v.InferOutput<typeof Greetings>;
export type GreetingJobStatus = v.InferOutput<typeof Status>;

/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
export const Greet = commandToken(`${ID}/greet`, {
  expose: ["agent", "mcp"],
  input: json(v.strictObject({ name: Name })),
  output: json(Greeting),
});

/** The count of greetings and the last name, kept by the server part. */
export const CountGreetings = commandToken(`${ID}/greetings`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: json(v.strictObject({})),
  output: json(Greetings),
});

/** Greets `name` later, as a job of the caller's: the server part's Workflow waits `seconds`,
 * then greets once. Answers with the job's id at once; system.jobs lists, follows and cancels it. */
export const GreetLater = commandToken(`${ID}/greet-later`, {
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      name: Name,
      seconds: v.pipe(
        v.number(),
        v.integer(),
        v.minValue(1),
        v.maxValue(MAX_WAIT),
        v.description(`How long to wait first (1 to ${MAX_WAIT} seconds)`),
      ),
    }),
  ),
  output: json(v.object({ job: v.string() })),
});

/** A greeting job's status: its Workflow instance's, and its greeting once complete. */
export const GreetingJob = commandToken(`${ID}/greeting-job`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: json(
    v.strictObject({
      job: v.pipe(v.string(), v.description("The job's id, as greet-later gave it")),
    }),
  ),
  output: json(Status),
  errors: {
    "not-found": json(
      v.pipe(v.object({ job: v.string() }), v.description('No greeting job "{job}"')),
    ),
  },
});

/** Opens the Hello view. */
export const ShowHello = commandToken(`${ID}/show`, {
  access: "read",
  output: json(v.object({ surfaceId: v.string() })),
});

/** The greetings, as the commands, the Hello view and other fragments reach them: the only part
 * of the runtime half that knows the server part. */
export interface GreeterApi {
  greetings(): Promise<Greetings>;
  /** Counts a greeting of `name`; the new count. */
  greet(name: string): Promise<number>;
  /** Starts a greeting later as a job of the caller's; its id. */
  greetLater(
    title: string,
    params: { name: string; seconds: number; greeting: string },
  ): Promise<string>;
  /** A greeting job's status; undefined for no such job. */
  greetingJob(job: string): Promise<GreetingJobStatus | undefined>;
}
export const Greeter = adapterToken<GreeterApi>(`${ID}/greeter`);

/** The greetings changed: a greeting counted, by a command or by a greeting later's Workflow. */
export const GreetingsChanged = changeToken<Greetings>(`${ID}/greetings-changed`);

/** The Hello view's object (one per runtime) and its type. */
export const HELLO_VIEW = "hello";
export const HELLO_TYPE = `${ID}/hello`;
