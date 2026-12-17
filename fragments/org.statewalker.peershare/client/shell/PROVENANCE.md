# Provenance

`client/shell/` is the session shell of httpeers (`apps/session-shell/src/` at commit `4795a79`, private,
not on npm), as sandclaw's `apps/peershare.app/src/vendor/session-shell/` carried it, plus that
app's WebSocket shim (`ws-shim.ts`). Files: `client.ts`, `errors.ts`, `policy.ts`, `relay.ts`,
`sw.ts`, `index.html`, `ws-shim.ts`.

The edits sandclaw made are kept, each marked in the code:

1. `policy.ts`: `isLocalHost` also accepts `*.localhost`, so every session gets an origin of its own
   on one machine (`ps-<name>.localhost`).
2. `policy.ts`: `frameAncestorsFor` (local only) also allows `https://127.0.0.1:*` and
   `https://*.localhost:*`.
3. `policy.ts`: `SESSION_ZONE` and `GHOST_ZONE` (the zone parent pages live in) are the build-time
   constants `__PEERSHARE_SESSION_ZONE__` and `__PEERSHARE_PARENT_ZONE__`
   (`PEERSHARE_SESSION_ZONE`, `PEERSHARE_PARENT_ZONE` for `scripts/build-shell.mjs`), defaulting to
   httpeers' own.
4. `client.ts`: a tuple cast for `noUncheckedIndexedAccess` (type only).

Here, Biome formats the files like the rest of the repository. Production behaviour is the
upstream's: a shell on a public zone accepts parents on its parent zone only, over https.
