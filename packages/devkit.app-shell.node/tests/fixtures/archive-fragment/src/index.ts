// A fragment for tests/archive.test.ts: a server part, one command over it, a client half.
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  via,
} from "@statewalker/core.kernel";

const ID = "org.example.archived";
const GREETING = "hello";

const server = defineServer({ greet: () => GREETING });
const Greet = commandToken(`${ID}/greet`, {
  title: "Greet",
  input: { type: "object" },
  output: { type: "string" },
});

const Greeter = adapterToken<{ greet(): Promise<string> }>(`${ID}/greeter`);

export default defineFragment({
  id: ID,
  client: { source: "client.ts", components: [] },
  server,
  contributes: [adapter(Greeter, forward("greet")), command(Greet, via(Greeter, "greet"))],
});
