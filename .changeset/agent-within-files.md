---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/system.agents": minor
"@statewalker/system.jobs": patch
---

An agent can be held to chosen files: `withinFiles(token, files)` (`@statewalker/core.sdk/access/tokens`) narrows a token so that every other file is hidden from it, in commands, searches, the agent's file tools and shell, and the jobs it starts. `principal().agent` then also names the files; `agentOf` (`@statewalker/core.sdk/access`) gives the agent's name, and `heldToPart` says whether an agent is held to a part of a folder only, and `notHeldToPart(scope, projects)` leaves those projects out, for what runs the whole folder as the runtime's own work (`holdsAll` is the same of a list of masks). What a build wrote in the folder is files as others: who holds an agent to a part leaves the output folder out, as the chat does. `WITHOUT_COLLECTIONS` leaves out the files that say what an agent is held to, and makes no part of a folder. Two conversations of one member that run at once keep each its own files. A scope made for a narrowed caller within another's (`withCaller`) says who that one is, and changes mounts as that one. A held agent sees the jobs it started under the same files, and no others.
