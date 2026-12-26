// In place of the Claude CLI: takes the arguments scripts/claude-model.ts gives it, and prints what
// `claude -p --output-format json` prints. The prompt says what: "CALL <tool> <arguments>" calls a
// tool, "FAIL" is a refusal, and anything else is repeated after the system prompt's first line.
import { readFileSync } from "node:fs";
import { text } from "node:stream/consumers";

const option = (name: string) => process.argv[process.argv.indexOf(name) + 1] ?? "";
const prompt = (await text(process.stdin)).trim();
const [system] = readFileSync(option("--system-prompt-file"), "utf8").split("\n");
const reply: Record<string, unknown> = {
  type: "result",
  is_error: false,
  total_cost_usd: 0.5,
  usage: { input_tokens: 7 },
};
const call = /CALL (\w+) (\{.*\})/.exec(prompt);
if (prompt.includes("FAIL"))
  Object.assign(reply, { is_error: true, api_error_status: 401, result: "Not signed in" });
else if (prompt === "ENV")
  reply.result = process.env.CLAUDE_CODE_DISABLE_ATTACHMENTS === "1" ? "attachments off" : "on";
else if (call && process.argv.includes("--json-schema")) {
  const { anyOf } = JSON.parse(option("--json-schema")).properties.answer;
  const known = anyOf.some(
    (a: { properties: { tool?: { const: string } } }) => a.properties.tool?.const === call[1],
  );
  const answer = known
    ? { tool: call[1], arguments: JSON.parse(call[2] ?? "") }
    : { text: "No tool" };
  Object.assign(reply, { result: "", structured_output: { answer } });
} else reply.result = `${system} | ${prompt}`;
console.log(JSON.stringify(reply));
