---
"@statewalker/system.agents": minor
"@statewalker/fragment.assistant": minor
"@statewalker/fragment.chat": minor
---

An answer is kept as a page only where everybody may read what its agent opened, in every turn of
the chat. The files that an agent opens with its own tools and the shell are on its turn's last
event (`read`), and `keep-answer` checks those of all turns since the agent began anew (`anew`, on
the message that began it), with the files those turns name.
