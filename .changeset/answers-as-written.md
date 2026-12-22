---
"@statewalker/system.agents": minor
---

A member sees the agent's answer while the model writes it: a turn's `progress` holds the answer's text so far, so the chat's and the assistant's views show it growing. It needs the statewalker-ai release that tells a running turn's `partial`; with an earlier one each answer still comes whole.
