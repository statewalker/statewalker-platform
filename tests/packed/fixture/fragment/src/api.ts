// The probe fragment's contract: one command, answered by its runtime half alone.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.example.packed-probe";
const { command } = declare(ID);

/** Answers `text`, prefixed. */
export const Echo = command("echo", {
  title: "Echo",
  input: { text: s.string({ maxLength: 100 }) },
  output: s.object({ text: s.string() }),
});
