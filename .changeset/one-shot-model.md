---
"@statewalker/system.agents": minor
"@statewalker/fragment.wiki": minor
"@statewalker/fragment.fsm-process": minor
---

system.agents gives a `Model` adapter: one-shot requests of the owner's model through the harness's
model gateway (statewalker/statewalker-root#944). The wiki's ask and fsm-process's agent states use
it in place of org.statewalker.model-proxy: an application lists system.agents, and the owner
chooses the model in its settings and keeps the key in her vault (`SetProviderKey`).
