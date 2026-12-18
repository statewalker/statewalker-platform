# @statewalker/core.access

Tokens and the authorizer of the platform: Biscuit session tokens minted at the edge, attenuated by their holders, verified and decided in the app runtime against one request's facts, and profile writes allowed to the owner's own token only.

## Provides

- Tokens: `issueToken`, `attenuate`, `asAgent` (narrowed for an agent: `agent(<name>)` in a later block, which `verifyToken` reports as `agent`; such a token runs only the commands exposed to agents, `expose` naming "agent": `authorized` refuses it any other with a 403, at the runtime's entry and in process alike, statewalker/statewalker-platform#363), `bearer` (from the `Authorization` header, else `?token=`), `verifyToken`, `revocationId`, `AuthError`.
- Decisions: `authorize` (401 if the token is missing, forged, expired or revoked; 403 if refused) and `authorizeProfileWrite`.
- Roles and teams: `levelOf`, `roleOf`, `memberLevel`. The access list names users and teams by role: owner (`admin`), editor (`write`), viewer (`read`).
- Path rules: `PathRule` (a URI or a glob, `hidden` / `read` / `write`, for a user or team, a role, everyone, or agents only with `agent: true`), `pathAccess(rules, subject, defaults?)` (the owner's rules, then those for agents never above the user, then the fragments' defaults, which only narrow and which an owner's rule of the same audience naming the defaulted path or something under it sets aside), `redact(value, visible)`, the safety net over what leaves the app runtime, and `covers(rules, defaults, from, to)`: whether whoever may read something under `to` may read `from` too, for every subject (conservative; what the runtime's own work may copy from a source into an output folder, statewalker/statewalker-root#859).

A session token says who its user is and when it expires. Its holder can narrow it with more blocks (an agent's token, a peer's grant); a later block adds checks but never rights, because the authorizer trusts only the first block and its own facts. A token's first block may name its user's teams; a team claimed in a later block counts for nothing. Path rules narrow a level under a path, never widen it; the most specific rule naming the principal wins. Every value goes into the Datalog as a parameter, never into its text.

## Requires

- `@statewalker/webrun-biscuit` ([Biscuit](https://www.biscuitsec.org/) tokens and Datalog).

## Use

```ts
import { attenuate, authorize, bearer, issueToken } from "@statewalker/core.access";

const token = issueToken(secretKeyHex, "alice"); // at the edge, signed with the root key
const agent = attenuate(token, 'check if operation("run"), command($c), class($c, "read");');

// in the app runtime: the facts of one request, deny by default
const user = authorize(bearer(request), publicKeyHex, {
  runtime: "alice/notes",
  owner: "alice",
  operation: "run",
  needs: "read",
  command: { id: "system.files/read", access: "read", expose: ["agent"] },
  rights: { bob: "read" },
});
```

```ts
const access = pathAccess([{ path: "resource://notes/private", mode: "hidden", role: "viewer" }], {
  user: "bob",
  level: "read",
});
access("resource+html://notes/private/plan.md"); // "hidden"
redact({ uris: ["resource://notes/a.md", "resource://notes/private/b.md"] }, (u) => access(u) !== "hidden");
// { uris: ["resource://notes/a.md"] }
```

Its users are `@statewalker/core.edge` (the token check) and `@statewalker/core.app-runtime` (the decision). The package is private until its first release is decided.

## Test

`tests/access.test.ts` (tokens, `authorize`, attenuation, revocation, `authorizeProfileWrite`) and `tests/paths.test.ts` (roles and teams, path rules, redaction), `tests/covers.test.ts` (`covers`). `pnpm test`.
