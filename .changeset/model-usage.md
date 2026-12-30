---
"@statewalker/system.agents": minor
---

What the owner's model reads and writes is recorded, by day, member, fragment and model, and the owners see it in the "Model usage" view (menu View; commands `usage` and `show-usage`, adapter `Usage`). A monthly limit in tokens, `system.agents/monthly-tokens`, stops the chats and refuses `Model.step` once it is reached. A fragment names itself with `Model.step`'s `for`. German, French and Russian texts are in `@statewalker/system.agents/l10n`.
