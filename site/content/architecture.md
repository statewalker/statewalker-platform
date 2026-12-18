---
title: Architecture
description: "How the StateWalker Platform is built on Durable Objects: the runtime, fragment-instance and profile cells, their RPC and their storage."
---

The app runtime is three kinds of Durable Object: one runtime cell per application, one cell per
fragment instance, one per profile. A fragment's server half lives in its instance's cell, keeps
its data in that cell's storage, and is reached over RPC.

This page is being written ([statewalker-root#892](https://github.com/statewalker/statewalker-root/issues/892)).
Until then, [`core.app-runtime`](/modules/core/core.app-runtime/) and
[`core.kernel`](/modules/core/core.kernel/) describe the pieces.
