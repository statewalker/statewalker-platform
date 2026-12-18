---
title: Compared
description: "The StateWalker Platform beside the plugin platforms people know (Visual Studio Code, Eclipse, Theia, IntelliJ and others): what it takes from them, what it does differently because a fragment's instance is a Durable Object, and where they are ahead."
agentSummary: "The platform beside Visual Studio Code, Eclipse, Theia and IntelliJ. It takes their concepts: a unit of extension with a reverse-domain id (a fragment), contributions registered with the host, typed tokens between units (closest to JupyterLab's requires/provides), commands as the common seam, a workspace of projects and resources, an application assembled from units. It differs because a fragment's server half is a Durable Object: one instance per app runtime with its own state and address, fragments meeting only in the app runtime, client and server halves apart in the format, one command for people, programs and agents, access checked where the data is, view state kept in the runtime, the same fragment on every host. The established platforms are ahead on ecosystem, declare-first lazy loading, isolation, tools and debugging, a settled API and documentation for authors."
---

Visual Studio Code, Eclipse, Theia and IntelliJ showed how far an application can go when its
features are plugins. The StateWalker Platform keeps their concepts: a unit of extension with an
id, contributions, commands, views and a workspace of projects.

A few words first. The platform's plugin is a **fragment**. An application is a list of fragments,
and each user's copy of an application is an **app runtime**: it loads the fragments and answers
every call. A fragment may have a **server half**, methods that keep its data, and a **client
half**, a module in the page. The server half runs in a **Durable Object**, the model Cloudflare
introduced for Workers: an object with a name, its own SQLite storage, reached by RPC, asleep when
idle ([Architecture](/architecture/)).

The table puts the platform beside the four IDE platforms people know best. Each cell links to its
source: the platform's documentation for the others, the code on `main` for this one.

| | Visual Studio Code | Eclipse | Theia | IntelliJ | StateWalker Platform |
| --- | --- | --- | --- | --- | --- |
| **Unit** | extension, declared in `package.json` ([manifest](https://code.visualstudio.com/api/references/extension-manifest)) | plug-in, an OSGi bundle with `plugin.xml` ([architecture](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/arch.htm)) | extension (build time) or plugin (run time) ([extensions](https://theia-ide.org/docs/extensions/)) | plugin, declared in `plugin.xml` ([configuration](https://plugins.jetbrains.com/docs/intellij/plugin-configuration-file.html)) | fragment: one `defineFragment(…)` object, no manifest file ([`fragment.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/fragment.ts)) |
| **What it adds** | contribution points under `contributes` ([list](https://code.visualstudio.com/api/references/contribution-points)) | extensions to extension points, read from a registry ([registry](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/runtime_registry.htm)) | contributions bound in InversifyJS containers ([services](https://theia-ide.org/docs/services_and_contributions/)) | extensions to extension points, services, actions ([extensions](https://plugins.jetbrains.com/docs/intellij/plugin-extensions.html)) | commands, adapters (typed services), view types, settings, menus, registered each time its app runtime wakes ([`fragment.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/fragment.ts)) |
| **How units reach each other** | commands, routed to the right host ([remote](https://code.visualstudio.com/api/advanced-topics/remote-extensions)) | Java calls, OSGi services, the registry ([OSGi life cycle](https://docs.osgi.org/specification/osgi.core/8.0.0/framework.lifecycle.html)) | injected services; RPC proxies to plugins ([plugin API](https://github.com/eclipse-theia/theia/blob/master/doc/Plugin-API.md)) | direct calls to services and extensions ([services](https://plugins.jetbrains.com/docs/intellij/plugin-services.html)) | typed tokens: a fragment `requires` what another provides, and the app runtime answers ([`tokens.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/tokens.ts)) |
| **Where plugin code runs** | one shared extension host per kind: local, web worker, remote ([host](https://code.visualstudio.com/api/advanced-topics/extension-host)) | the IDE's JVM ([OSGi life cycle](https://docs.osgi.org/specification/osgi.core/8.0.0/framework.lifecycle.html)) | frontend and backend; a plugin host process ([architecture](https://theia-ide.org/docs/architecture/)) | the IDE's JVM, a class loader per plugin ([class loaders](https://plugins.jetbrains.com/docs/intellij/plugin-class-loaders.html)) | contributions in the app runtime; the server half in one Durable Object per app runtime and fragment ([`fragment-cell.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/fragment-cell.ts)) |
| **Plugin state** | `globalState`, `workspaceState`, storage folders ([capabilities](https://code.visualstudio.com/api/extension-capabilities/common-capabilities)) | preference scopes, the workspace ([preferences](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/runtime_preferences.htm)) | injected services for extensions; VS Code's storage API for VS Code extensions ([VS Code extensions](https://theia-ide.org/docs/user_install_vscode_extensions/)) | `PersistentStateComponent`, XML files ([state](https://plugins.jetbrains.com/docs/intellij/persisting-state-of-components.html)) | the instance's own key-value store and SQL tables ([`fragment.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/fragment.ts)) |
| **Agents** | language model tools, a second API beside commands; MCP servers ([tools](https://code.visualstudio.com/api/extension-guides/ai/tools)) | no platform-level agent API; the Eclipse Foundation's AI work is in Theia ([Theia AI](https://theia-ide.org/docs/theia_ai/)) | Theia AI: agents and tool functions with a JSON Schema ([Theia AI](https://theia-ide.org/docs/theia_ai/)) | a bundled MCP server; plugins add `McpToolset`s ([MCP server](https://www.jetbrains.com/help/idea/mcp-server.html)) | the commands themselves: a JSON Schema input and `agent`, `mcp`, `http` exposures ([`tokens.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/tokens.ts)) |
| **Client and server** | added later: `extensionKind` picks a side ([remote](https://code.visualstudio.com/api/advanced-topics/remote-extensions)) | a desktop JVM, SWT by default ([RCP](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/rcp.htm)) | frontend and backend from the start ([architecture](https://theia-ide.org/docs/architecture/)) | added later: Split Mode modules ([Split Mode](https://plugins.jetbrains.com/docs/intellij/split-mode-and-remote-development.html)) | a client half and a server half, each optional, declared apart ([`fragment.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/fragment.ts)) |
| **Install without restart** | yes since 1.31 ([1.31](https://dev.to/vscode/vscode-no-reload-extension-install-in-version-131-59fe)); an update by restarting extensions since 1.88 ([1.88](https://code.visualstudio.com/updates/v1_88)) | when the plug-in is written for it ([FAQ](https://github.com/eclipse-platform/eclipse.platform/blob/master/docs/FAQ/FAQ_How_do_I_make_my_plug-in_dynamic_aware.md)) | plugins yes, extensions are compiled in ([extensions](https://theia-ide.org/docs/extensions/)) | under conditions, else a restart ([dynamic plugins](https://plugins.jetbrains.com/docs/intellij/dynamic-plugins.html)) | yes, from the fragments its host carries (its catalog); an app runtime reassembles on each change ([`runtime-cell.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/runtime-cell.ts)) |

## What the platform takes from them

**A unit of extension with a reverse-domain id.** A fragment is what Eclipse calls a plug-in, and
its id reads like one: `org.statewalker.markdown` (the platform's own core fragments use
`system.`, as in `system.files`). The commands, view types and settings it defines start with that
id (`org.statewalker.hello/greet`), and the kernel refuses a fragment that defines one under
another ([`fragment.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/fragment.ts)).

**Contributions, registered with the host.** A fragment contributes commands, adapters, view
types, settings and menus, as a VS Code extension contributes to `contributes`
([contribution points](https://code.visualstudio.com/api/references/contribution-points)) and a
Theia extension binds a `CommandContribution`
([services and contributions](https://theia-ide.org/docs/services_and_contributions/)).

**Typed tokens between units.** A token is a string id with a TypeScript type attached, such as
`system.files/content`. A fragment names the tokens it `requires`, and the app runtime
answers with whichever fragment provides them. This is closest to JupyterLab, where a plugin lists
`requires` and `provides` tokens and the application wires them
([JupyterLab](https://jupyterlab.readthedocs.io/en/latest/extension/extension_dev.html)), and to
Theia's dependency injection, where a service is an interface named by a symbol
([services](https://theia-ide.org/docs/services_and_contributions/)). The platform has no
schema-typed extension points like Eclipse's: a token is the contract.

**Commands as the common seam.** VS Code routes a command to the extension that registered it,
wherever that extension runs, its arguments sent as JSON
([remote extensions](https://code.visualstudio.com/api/advanced-topics/remote-extensions)). On the
platform too, a command is the one thing a button, a menu, a program and an agent all call.

**A workspace of projects and resources.** Eclipse's resources plug-in gives plug-ins a workspace
of projects, folders and files
([resources](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/resInt.htm)),
and its file system API names every file by a URI whose scheme picks the storage
([EFS](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/resAdv_efs_api.htm)).
The platform has a workspace per app runtime, projects in it, and files as resources at
`resource://<mount point>/<path>`. A mount is where a storage attaches: a directory, the browser's
private file system, an S3 bucket or a SQLite database.

**An application assembled from units.** An Eclipse RCP application is a set of plug-ins
([RCP](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/rcp.htm)); a
Backstage app assembles its plugins' extensions into one tree
([Backstage frontend](https://backstage.io/docs/frontend-system/architecture/index)). A platform
application is a list of fragments, as data ([Why](/why/)).

## What the platform does differently

The first two differences come from the Durable Object; the others are choices the platform made
alongside it.

**The instance has state and an address of its own.** Each fragment with a server half gets one
Durable Object per app runtime, named `<user>/<name>/<fragment id>`. Its methods get the
instance's key-value store, its SQL tables, an alarm and the host's file storages
([`fragment-cell.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/fragment-cell.ts)).
The data survives sleep and restarts, and the instance wakes on the next call or its alarm. VS
Code and IntelliJ also give an extension storage
([VS Code](https://code.visualstudio.com/api/extension-capabilities/common-capabilities),
[IntelliJ](https://plugins.jetbrains.com/docs/intellij/persisting-state-of-components.html)), but
the extension itself is one object in the IDE's memory. Here the unit of storage is also the unit
of addressing: there is one instance per user's app runtime, found by its name, on whichever host
holds that runtime.

**Fragments meet in the app runtime, not by calling each other.** A fragment's instance is called
by its own app runtime only. It never calls another fragment's instance, and fragments never hand
each other references: they ask the workspace for a token, and the runtime answers
([Architecture](/architecture/)). Backstage takes the same line on its backend, where plugins talk
only over the wire, never through each other's code
([Backstage backend](https://backstage.io/docs/backend-system/architecture/index)). In Theia the
plugin host's side holds a handle to objects that live on the other side
([plugin API](https://github.com/eclipse-theia/theia/blob/master/doc/Plugin-API.md)); the platform
has no such handles, only cloned arguments and results.

**Client and server kept apart in the format.** VS Code tells an extension which side to run on
with `extensionKind`
([remote extensions](https://code.visualstudio.com/api/advanced-topics/remote-extensions)), and
IntelliJ's Split Mode places a plugin's modules by their dependencies
([Split Mode](https://plugins.jetbrains.com/docs/intellij/split-mode-and-remote-development.html)):
both say after the fact where code written for one process should go. A fragment's definition
names its parts by place: the server half runs in its instance, the client half in the page, the
contributions in the app runtime. Either half is optional; many fragments have no server half.

**One command for people, programs and agents.** In VS Code an agent reaches a language model tool,
declared and registered beside the extension's commands
([tools](https://code.visualstudio.com/api/extension-guides/ai/tools)); in IntelliJ a plugin
writes an `McpToolset` for MCP clients
([MCP tools](https://www.jetbrains.com/help/mps/writing-mps-mcp-tools-plugin.html)). On the
platform the command token carries a JSON Schema of its input and an `expose` list: `agent`,
`mcp`, `http`
([`tokens.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.kernel/src/tokens.ts)).
The app runtime serves the same command as an MCP tool, an HTTP route and an entry of its OpenAPI
document, under one access check ([Why](/why/)).

**Access checked where the data is.** VS Code's Workspace Trust guide warns that a command hidden in
an untrusted workspace "can still be called", so an extension must check trust in its own code
([Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust)). The app
runtime checks every call against the caller's role (owner, editor or viewer) and the owner's path
rules (paths hidden or read-only for some members), filters every reply, and keeps
the owner's consent for each fragment: allow, ask or block
([`runtime-cell.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/runtime-cell.ts)).

**A view's state lives with the data.** Visual Studio's Remote UI binds controls drawn by the IDE to
a view model in the extension's process
([Remote UI](https://learn.microsoft.com/en-us/visualstudio/extensibility/visualstudio-extensibility/how-it-works/remote-ui?view=visualstudio)).
The platform keeps a view's state in the same way, in the app runtime rather than in the page: a
**view object**. Each page it is opened for draws it as an A2UI surface (A2UI is a declarative
description of components), or with a React component from the fragment's client half, so two
people, or a person and an agent, can work in the same view ([`runtime-views.ts`](https://github.com/statewalker/statewalker-platform/blob/main/packages/core.app-runtime/src/runtime-views.ts)).
Remote UI warns that its asynchronous binding can race; the platform has the same problem with
more writers.

**The same fragment on every host.** VS Code runs extensions on the desktop, on a remote machine
and in a browser's web worker
([extension host](https://code.visualstudio.com/api/advanced-topics/extension-host)). The
platform's application is one Worker that runs on Node, on workerd (the open-source Workers
runtime), on CellB (a Durable Objects runtime for Node, Bun and browsers) and in a browser tab. On
Cloudflare the deployment splits it, from the same code, into the runtime's Worker and one Worker
per fragment server half ([Runs everywhere](/runs-everywhere/)).

**Durable long-running work, in progress.** The platform has decided that long work (a build, an
import, an agent's task) runs as Workflows, Cloudflare's model of durable steps, which a fragment starts and the runtime
lists. The decision is recorded
([ADR](https://github.com/statewalker/statewalker-root/blob/main/subjects/platform/adr/2026-12-18-jobs-as-workflows.md));
the work is in progress: on `main`, every host runs Workflows as jobs, builds run as jobs and
resume after a restart, and the other long work (an export, a re-index) has not moved yet.

## Where the established platforms are ahead

**Ecosystem.** VS Code has a Marketplace with malware scanning, verified publishers, signatures and
a block list
([runtime security](https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security));
Theia installs VS Code extensions from the Open VSX Registry
([VS Code extensions](https://theia-ide.org/docs/user_install_vscode_extensions/)); JetBrains
distributes plugins, paid ones included
([dynamic plugins](https://plugins.jetbrains.com/docs/intellij/dynamic-plugins.html)); Office
add-ins are published to Microsoft's marketplace
([Office add-ins](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).
The platform has no catalogue of third-party fragments. A runtime installs only the fragments its
host carries, and those are bundled with the application's Worker.

**Declare first, load later.** VS Code reads an extension's contributions from its manifest and
loads its code only on an activation event
([activation events](https://code.visualstudio.com/api/references/activation-events)); Eclipse
creates a contribution's class only when it is needed
([plug-in architecture](https://eclipse.org/articles/Article-Plug-in-architecture/plugin_architecture.html)).
The platform has no manifest to read: an app runtime runs every fragment's contributions each time
it wakes. Its instances are lazy, its contributions are not.

**Isolation.** Grafana runs each backend plugin as a subprocess, so a plugin "can't crash your
Grafana process"
([backend plugins](https://grafana.com/developers/plugin-tools/key-concepts/backend-plugins/));
Figma splits a plugin into a sandbox and an iframe
([how plugins run](https://developers.figma.com/docs/plugins/how-plugins-run/)). On the platform a
fragment's storage is its own, but its contributions run in the app runtime beside every other
fragment's, and outside Cloudflare its server half shares the Worker with the rest. This is no
stronger than VS Code's extension host, which "has the same permissions as VS Code itself"
([runtime security](https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security)).

**Tools and debugging.** Eclipse ships the Plug-in Development Environment
([architecture](https://help.eclipse.org/latest/topic/org.eclipse.platform.doc.isv/guide/arch.htm));
Visual Studio debugs an extension with F5
([inside the SDK](https://learn.microsoft.com/en-us/visualstudio/extensibility/visualstudio.extensibility/inside-the-sdk/inside-the-sdk));
LSP and DAP give editors and debuggers a common protocol
([LSP](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/),
[DAP](https://microsoft.github.io/debug-adapter-protocol/overview)). The platform's tools are a
handful of agent skills and a development shell (`devkit.app-shell.node`); nothing yet steps through a call from the page
to an app runtime to a fragment instance on another host.

**A settled API.** VS Code's contribution points, IntelliJ's extension points and Office.js have
years of compatibility behind them. The platform's contracts are still being decided, one ADR at a
time, and a fragment written today may need changes.

**Documentation for authors.** Each of these platforms has a full guide for plugin authors. The
platform has this site, its modules' READMEs and [Build a fragment](/build-a-fragment/).

## Others worth knowing

- **Visual Studio** runs new extensions in a process of their own, and keeps older features
  in-process
  ([extensibility](https://learn.microsoft.com/en-us/visualstudio/extensibility/visualstudio.extensibility/visualstudio-extensibility)).
- **JupyterLab** loads prebuilt extensions without a rebuild, and a plugin with `autoStart: false`
  activates only when another plugin requires its token
  ([JupyterLab](https://jupyterlab.readthedocs.io/en/latest/extension/extension_dev.html)).
- **Obsidian** frees everything a plugin registered when the plugin unloads, so cleanup follows
  registration and is not written by hand
  ([Component](https://docs.obsidian.md/Reference/TypeScript+API/Component)).
- **Office add-ins** are web apps declared by a manifest, running sandboxed on Windows, Mac, iPad
  and the web ([Office add-ins](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).

The research behind this page, with every source, is
[`plugin-platforms-compared.md`](https://github.com/statewalker/statewalker-root/blob/main/subjects/platform/research/plugin-platforms-compared.md)
in statewalker-root.
