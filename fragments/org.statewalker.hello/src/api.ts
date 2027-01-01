// The hello fragment's public contract, in the fragment declaration API: its id, its commands with
// their title, input, output and errors (written in core.sdk's schema API, plain JSON Schema as
// they are), its adapter, its typed change and its view. Copy it to start a fragment: every key is
// `<id>/<local>` in kebab-case, built by `declare(ID)` from the id written once. It imports only
// core.sdk's declaration and schema API, so a build can evaluate it into `api.json`.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.hello";
const { command, adapter, change, viewObject } = declare(ID);

/** The longest name greeted, in characters. */
export const MAX_NAME = 100;

/** The longest wait of a greeting later, in seconds. */
export const MAX_WAIT = 3600;

const Name = s.string({
  pattern: /\S/,
  maxLength: MAX_NAME,
  description: `Who to greet (1 to ${MAX_NAME} characters)`,
});
const Count = s.integer({ minimum: 0 });
const Greeting = s.object({ message: s.string(), count: Count });
const GreetingsSchema = s.object({ count: Count, last: s.nullable(s.string()) });
const Status = s.object({
  status: s.string(),
  output: s.optional(Greeting),
  error: s.optional(s.unknown()),
});

/** How many greetings, and the last name greeted. */
export type Greetings = Infer<typeof GreetingsSchema>;

/** A greeting job's status, as its Workflow's instance has it, with its greeting once done. */
export type GreetingJobStatus = Infer<typeof Status>;

// a record of schemas is a strict object: `{ name: Name }` takes `name` and nothing else

/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
export const Greet = command("greet", {
  title: "Greet",
  description: "Greets someone by name.",
  categories: ["Demo"],
  tags: ["demo.greetings"],
  keywords: ["example"],
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});

/** The count of greetings and the last name, kept by the server part. */
export const CountGreetings = command("greetings", {
  title: "Greetings",
  description: "Tells how many greetings there were, and who was greeted last.",
  categories: ["Demo"],
  tags: ["demo.greetings"],
  keywords: ["example", "count"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: GreetingsSchema,
});

/** Greets `name` later, as a job of the caller's: the
 * server part's Workflow "greet-later" waits `seconds`, then greets once. Answers with the job's
 * id at once; system.jobs lists, follows and cancels it. */
export const GreetLater = command("greet-later", {
  title: "Greet later",
  description: "Greets someone after some seconds, as a background job.",
  categories: ["Demo"],
  tags: ["demo.greetings"],
  keywords: ["example", "job"],
  expose: ["agent", "mcp"],
  input: {
    name: Name,
    seconds: s.integer({
      minimum: 1,
      maximum: MAX_WAIT,
      description: `How long to wait first (1 to ${MAX_WAIT} seconds)`,
    }),
  },
  output: s.object({ job: s.string({ description: "The job's id" }) }),
});

/** A greeting job's status: its Workflow instance's, and its greeting once complete. */
export const GreetingJob = command("greeting-job", {
  title: "Greeting job",
  description: "Tells where a greeting made as a background job stands.",
  categories: ["Demo"],
  tags: ["demo.greetings"],
  keywords: ["example", "job"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { job: s.string({ description: "The job's id, as greet-later gave it" }) },
  output: Status,
  errors: {
    "not-found": s.object({ job: s.string() }, { description: 'No greeting job "{job}"' }),
  },
});

/** Opens the Hello view. */
export const ShowHello = command("show", {
  title: "Hello",
  tags: ["demo", "development"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** The greetings, as the commands, the Hello view and other fragments reach them: the only part
 * of the runtime half that knows the server part. It acts as its caller. The server part's
 * methods are checked against it (`ServerOf<GreeterApi>`, src/server.ts). */
export interface GreeterApi {
  greetings(): Promise<Greetings>;
  /** Counts a greeting of `name`; the new count. */
  greet(name: string): Promise<number>;
  /** Starts a greeting later as a job of the caller's; its id. */
  greetLater(
    title: string,
    params: { name: string; seconds: number; greeting: string },
  ): Promise<string>;
  /** A greeting job's status; `GreetingJob`'s declared error "not-found", as data, for no such
   * job (an error crossing RPC keeps none of its fields). */
  greetingJob(job: string): Promise<GreetingJobStatus | Failed<"not-found", { job: string }>>;
}
export const Greeter = adapter<GreeterApi>("greeter");

/** The greetings changed: a greeting counted, by a command or by a greeting later's Workflow. */
export const GreetingsChanged = change<Greetings>("greetings-changed");

/** The Hello view's object (one per runtime) and its type. */
export const Hello = viewObject("hello");
export const HELLO_VIEW = Hello.id;
export const HELLO_TYPE = Hello.type;
