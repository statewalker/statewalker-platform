---
"@statewalker/kernel-legacy.core": minor
---

A forwarded fetch to fragment instances (statewalker/statewalker-root#813, #736). The app runtime object answers `/runtimes/<user>/<name>/fragments/<fragment id>/<path>` with any method by forwarding the request, at `/<path>`, to the fragment instance's own `fetch`. It does so only for a fragment of that app runtime that has an instance and a service binding, and answers 404 otherwise. The forward goes through the fragment's entrypoint: `serveFragment`'s `fetch` now takes a request naming the instance and the envelope in `INSTANCE_HEADER` and `ENVELOPE_HEADER`, checks them as `invoke` does, and passes the checked envelope on to the instance. Any other request still answers 404. It is a plain fetch through the service binding, so WebSocket upgrades and streamed bodies pass unchanged.
