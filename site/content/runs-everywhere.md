---
title: Runs everywhere
description: "The same application code in a browser tab (CellB), on a server (Node, CellB or workerd), in a mesh of peers and on Cloudflare."
---

Each application on the platform is one Worker. The hosts run it as it is: Node in-process,
workerd, Cloudflare, CellB on Node and on Bun, and CellB in a browser tab. Every application's
scenario runs on each of them in CI.

This page is being written ([statewalker-root#892](https://github.com/statewalker/statewalker-root/issues/892)).
Until then, the hosts' READMEs say how each one runs:
[`core.host.node`](/modules/core/core.host.node/),
[`core.host.workerd`](/modules/core/core.host.workerd/) and
[`core.host.browser`](/modules/core/core.host.browser/).
