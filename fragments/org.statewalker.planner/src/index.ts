// The planner fragment (statewalker/statewalker-root#847, A6; apps/assistant's planner): only an
// agent plugin on the assistant's plugin point: instructions, a `day-plan` skill and an
// `organizer` agent, which join every session while it is installed and leave with it. It has no
// server part; its contributions are data (an array), its version its package's.

import { defineFragment, provide } from "@statewalker/core.kernel";
import { AgentPlugin } from "@statewalker/fragment.assistant/api";
import { ID } from "./api.js";

export default defineFragment({
  id: ID,
  title: "Planner",
  contributes: [
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({
        name: "planner",
        instructions: "Plan the user's day from their todos: list them, then order them.",
        skills: ["day-plan"],
        agents: ["organizer"],
      }),
    }),
  ],
});
