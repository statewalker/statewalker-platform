// The exchanges of the isomorphism demo: requests to the template application's app runtime, the
// same on every host, and how to send them. scripts/record-workerd.ts sends them to workerd and
// records the answers (lib/demos/hello-workerd.json); the Runs everywhere page sends them to CellB
// in the reader's tab and compares. Every request goes through the host's edge, as HTTP.

export interface Exchange {
  /** What the request does, for a person. */
  label: string;
  method: "GET" | "POST";
  path: string;
  body?: unknown;
}

export interface Answer {
  status: number;
  json: unknown;
}

const RT = "alice/template";
const api = (label: string, method: string, ...args: unknown[]): Exchange => ({
  label,
  method: "POST",
  path: `/runtimes/${RT}/api/${method}`,
  body: { name: RT, args },
});
const mcp = (label: string, id: number, method: string, params?: unknown): Exchange => ({
  label,
  method: "POST",
  path: `/runtimes/${RT}/mcp`,
  body: { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) },
});

export const EXCHANGES: Exchange[] = [
  api("Create alice's runtime of the template", "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.template",
  }),
  api("Greet Ada", "run", "org.statewalker.hello/greet", { name: "Ada" }),
  api("Greet a blank name", "run", "org.statewalker.hello/greet", { name: " " }),
  api("How many greetings", "run", "org.statewalker.hello/greetings", {}),
  api("The commands it answers", "commands"),
  mcp("An agent lists the tools (MCP)", 1, "tools/list"),
  mcp("An agent greets Grace (MCP)", 2, "tools/call", {
    name: "org_statewalker_hello__greet",
    arguments: { name: "Grace" },
  }),
  api("Open the Hello view", "run", "org.statewalker.hello/show", {}),
];

/** Sends every exchange in order with `send` (a host's edge, signed in as alice). */
export async function runExchanges(
  send: (exchange: Exchange) => Promise<Answer>,
): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const exchange of EXCHANGES) answers.push(await send(exchange));
  return answers;
}

/** Whether two answers are the same: the same status and the same JSON. */
export const same = (a: Answer, b: Answer) =>
  a.status === b.status && JSON.stringify(a.json) === JSON.stringify(b.json);
