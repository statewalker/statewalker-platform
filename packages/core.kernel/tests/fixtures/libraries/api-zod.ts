// hello's contract written in zod 4 through the kernel's `./schema` entry (research 10): zod's
// schemas carry `~standard.jsonSchema`, so no converter is given.
import * as z from "zod";
import { declare, type Infer, s } from "../../../src/schema.js";

export const ID = "org.statewalker.hello";
const { command } = declare(ID);

const Name = z.string().regex(/\S/).max(100).describe("Who to greet");
const Count = z.int().min(0);
const Greeting = z.object({ message: z.string(), count: Count });
const GreetingsSchema = s.from(z.object({ count: Count, last: z.string().nullable() }));
const Status = z.object({
  status: z.string(),
  output: Greeting.optional(),
  error: z.unknown().optional(),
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
  input: { name: Name, seconds: z.int().min(1).max(3600) },
  output: z.object({ job: z.string().describe("The job's id") }),
});
export const GreetingJob = command("greeting-job", {
  title: "Greeting job",
  access: "read",
  input: { job: z.string() },
  output: Status,
  errors: {
    "not-found": z.object({ job: z.string() }).describe('No greeting job "{job}"'),
  },
});
