---
"@statewalker/core.host": patch
"@statewalker/devkit.app.node": minor
---

A visitor of a public address can't write where they come from: with no web server in front, `X-Forwarded-For` and the like are dropped and hold the address of the connection (`tellVisitor` of `@statewalker/core.host`; `servePage` and the CellB server use it, workerd tells it to the edge). What a server in front says is believed when it is on this machine or its private network, or named in `TRUSTED_PROXIES` (addresses and networks): a server that Cloudflare connects to with nothing between needs Cloudflare's networks there, or its visitors count as few. So the limit of model tokens that each visitor of a page has holds without a proxy too.
