// hello's contract on the kernel's builders (fragments/org.statewalker.hello/src/api.ts): the
// reference the library twins (api-valibot.ts, api-zod.ts) are compared with (research 10).
import { declare, type Infer, s } from "../../../src/schema.js";

export const ID = "org.statewalker.hello";
const { command } = declare(ID);

const Name = s.string({ pattern: /\S/, maxLength: 100, description: "Who to greet" });
const Count = s.integer({ minimum: 0 });
const Greeting = s.object({ message: s.string(), count: Count });
const GreetingsSchema = s.object({ count: Count, last: s.nullable(s.string()) });
const Status = s.object({
  status: s.string(),
  output: s.optional(Greeting),
  error: s.optional(s.unknown()),
});
export type Greetings = Infer<typeof GreetingsSchema>;

export const Greet = command("greet", {
  title: "Greet",
  expose: ["agent", "mcp"],
  input: { name: Name },
  output: Greeting,
});
export const CountGreetings = command("greetings", {
  title: "Greetings",
  access: "read",
  input: {},
  output: GreetingsSchema,
});
export const GreetLater = command("greet-later", {
  title: "Greet later",
  input: { name: Name, seconds: s.integer({ minimum: 1, maximum: 3600 }) },
  output: s.object({ job: s.string({ description: "The job's id" }) }),
});
export const GreetingJob = command("greeting-job", {
  title: "Greeting job",
  access: "read",
  input: { job: s.string() },
  output: Status,
  errors: {
    "not-found": s.object({ job: s.string() }, { description: 'No greeting job "{job}"' }),
  },
});
