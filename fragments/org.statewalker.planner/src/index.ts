// The planner fragment (statewalker/statewalker-root#847, A6; apps/assistant's planner): only an
// agent plugin on the assistant's plugin point with a `day-plan` skill, which joins every session
// while it is installed and leaves with it. It has no
// server part; its contributions are data (an array), its version its package's.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { AgentPlugin, type AgentSkill } from "@statewalker/fragment.assistant/api";
import { ID } from "./api.js";

const DAY_PLAN: AgentSkill = {
  name: "day-plan",
  description: "to plan the user's day, or to say what to do first. Read this before you answer.",
  text: `# A plan of the day

1. List the user's todos. Where the application keeps notes, look there for dates and promises too.
2. Order them: what is due today, then what others wait for, then what takes a few minutes, then the rest. Leave for tomorrow what does not fit, and say so.
3. Answer with a short numbered list, each with why it is there. Name only todos that exist.
4. Offer to change the todos so. Change nothing before the user agrees.
`,
};

export default defineFragment({
  id: ID,
  title: "Planner",
  contributes: [
    provide(AgentPlugin, {
      level: "workspace",
      create: () => ({
        name: "planner",
        skills: [DAY_PLAN],
      }),
    }),
  ],
});
