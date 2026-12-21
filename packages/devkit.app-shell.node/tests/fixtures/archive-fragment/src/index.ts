// A fragment for tests/archive.test.ts: a server part, one command over it, a client half.
import { command, commandToken, defineFragment, defineServer } from "@statewalker/core.kernel";

const ID = "org.example.archived";
const GREETING = "hello";

const server = defineServer({ greet: () => GREETING });
const Greet = commandToken<Record<string, never>, string>(`${ID}/greet`);

export default defineFragment({
  id: ID,
  version: "1.2.3",
  client: { source: "client.ts", components: [] },
  server,
  contributes: (f) => [command(Greet, async () => f.server.greet() as Promise<string>)],
});
