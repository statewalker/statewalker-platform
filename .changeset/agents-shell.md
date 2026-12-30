---
"@statewalker/system.agents": minor
---

The commands exposed to agents run in the agent's shell too, under the same policy, so their answers pipe into `jq`, `grep` and files in one step: `search "late fees" | jq -r '.results[].uri' | doc-text | grep -i penalty`. `doc-text` writes Word, Excel, PowerPoint and PDF documents as Markdown. A turn's host gives them as `AgentTurnHost.commands`. `node` scripts run in the shell where the host isolates them.
