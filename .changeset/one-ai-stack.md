---
"@statewalker/fragment.assistant": minor
"@statewalker/fragment.chat": minor
"@statewalker/fragment.planner": minor
---

One AI stack (statewalker/statewalker-root#945): the assistant's turns, and the chat's through it,
run only on statewalker-ai's harness through system.agents, which the assistant now requires. The
fake model, the assistant's own tool loop and session store, and org.statewalker.model-proxy are
gone. Where no agents run (plain Node, or before the owner chose a model), a turn throws why, and
the Chat view and a chat session's view show it. `RunTurn` no longer takes a `history`: the
harness thread keeps it. Turns kept before a session had a thread stay readable in its view.
