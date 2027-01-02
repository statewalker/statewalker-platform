---
description: "What each reference page of the core packages answers."
---

# Package reference

Each core package has a README that says what it does, how to use it and how it is built. These pages hold the detail: every rule, name and limit. Start with a README, and come here with a question.

| Page | Answers |
| --- | --- |
| [core.sdk](core.sdk.md) | How is a fragment declared, what does its server part get, how do jobs, instances, projects and access rules behave? |
| [core.host](core.host.md) | What do the runtime's cells do: running commands, questions to a person, jobs, views? |
| [Categories and tags of commands](command-tags.md) | Which category and tags does a command get, and which commands does each capability hold? |
| [HTTP API](http-api.md) | Which address does what, over HTTP, WebSocket and MCP, and what do errors look like? |
| [Loading fragments at run time](run-time-loading.md) | How does a runtime install, upgrade and run a fragment that was not built into its host? |
| [Fragments from git repositories](fragment-repositories.md) | Where does an application find fragments, which versions does it take, and how does a build of a project run at once? |
| [core.host.workerd](core.host.workerd.md) | What does a Worker of the platform need in its configuration, on workerd and on Cloudflare? |
| [core.shell.browser](core.shell.browser.md) | How does the page start, connect, apply a brand and hold the vault? |
| [What a search found, marked](found-text.md) | How does a document mark the words a search found, and what does each kind of file mark? |
| [UI components](ui-components.md) | Which components does `core.ui.view-shadcn` offer, and how do the toolbar and the tree behave? |
| [devkit.app.node](devkit.app.node.md) | What does each build produce, and how does each host run it? |

Every export's signature is in the API pages: [core.sdk](https://platform.statewalker.com/api/core.sdk/), [core.host](https://platform.statewalker.com/api/core.host/), [core.host.node](https://platform.statewalker.com/api/core.host.node/), [core.host.workerd](https://platform.statewalker.com/api/core.host.workerd/), [core.host.browser](https://platform.statewalker.com/api/core.host.browser/) and
[core.shell.browser](https://platform.statewalker.com/api/core.shell.browser/). To learn how to write a fragment, read the [fragment guide](../guide/README.md).
