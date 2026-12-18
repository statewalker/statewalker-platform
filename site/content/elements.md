---
title: Elements
description: "The platform's elements and how they talk to each other: core, fragments and commands; workspaces, projects and resources; client and server halves; HTTP and RPC; views and A2UI."
---

The core is a fixed list of packages; everything else is a fragment. A fragment contributes
commands, views, settings and menus, and has up to two halves: a server half in its instance's
Durable Object and a client half in the page.

This page is being written ([statewalker-root#892](https://github.com/statewalker/statewalker-root/issues/892)).
Until then, [the modules overview](/modules/) maps every package, fragment and application.
