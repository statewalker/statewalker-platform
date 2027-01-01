---
"@statewalker/system.agents": patch
"@statewalker/system.explorer": patch
"@statewalker/system.files": patch
"@statewalker/system.jobs": patch
"@statewalker/system.s3": patch
"@statewalker/system.workbench": patch
"@statewalker/core.sdk": minor
---

Every command has one category and its tags, from one list of words.

- Seven categories in place of 28: Files, Notes, Assistant, Development, Sharing, Activity and Workspace.
- A command that does something has one capability as its tag, `<subject>.<read|write|run|share|manage>`, with more detail or none (`git.write.branches`). One that only opens a view has its subject alone (`git`).
- **Changed:** tags made by other rules have new names: `files.organize` is `files.write.organize`, `git.inspect` is `git.read`. `docs/reference/command-tags.md` lists them all.
- `isCapability` and `CAPABILITY_ACTIONS` of `@statewalker/core.sdk` tell a capability from a tag for finding, for placing a view, or for the code (`agents.ask-first`).
- The assistant is told the subjects of each category beside the number of its commands.
