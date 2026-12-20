# @statewalker/core.access

Who may do what on an app runtime: Biscuit session tokens that the edge mints and their holders can narrow, the authorizer that decides one request against them, and path rules that hide or narrow parts of a mount for some users or for agents. The edge and the app runtime both use it.

## Provides

- Tokens: `issueToken`, `attenuate`, `asAgent`, `bearer` (from the `Authorization` header, else `?token=`), `verifyToken`, `revocationId` and `revocationOf` (the id with the time the token expires), `hex`, `AuthError`.
- Agents: `asAgent(token, name)` adds `agent(<name>)` in a later block, which `verifyToken` reports as `agent`. Such a token runs only the commands exposed to agents (`expose` naming "agent"): `authorized` refuses any other with a 403, at the runtime's entry and in process alike.
- Decisions: `authorize` (the user; 401 if the token is missing, forged, expired or revoked, 403 if refused), `authorized` (the user with the token's teams and agent) and `authorizeProfileWrite` (only the owner's own token writes their profile). The facts of one request are a `Facts`.
- Roles and teams: `levelOf`, `roleOf`, `memberLevel`. The access list names users and teams by role: owner (`admin`), editor (`write`), viewer (`read`).
- Path rules: `PathRule` (a URI or a glob, `hidden` / `read` / `write`, for a user or team, a role, everyone, or agents only with `agent: true`) and `pathAccess(rules, subject, defaults?)`. The owner's rules come first, then those for agents, never above the user, then the fragments' defaults, which only narrow; an owner's rule of the same audience that names the defaulted path, or something under it, sets a default aside. `resourceOf` gives the one spelling of a URI the rules compare (a view URI's resource).
- `redact(value, visible)` and `urisIn(value)`: the safety net over what leaves the app runtime. Hidden URIs are dropped from lists and nulled in fields.
- `covers(rules, defaults, from, to)`: whether whoever may read something under `to` may read `from` too, for every subject. It is conservative; the runtime uses it to decide what its own work may copy from a source into an output folder.

A session token says who its user is and when it expires. Its holder can narrow it with more blocks (an agent's token, a peer's grant); a later block adds checks but never rights, because the authorizer trusts only the first block and its own facts. A token's first block may name its user's teams; a team claimed in a later block counts for nothing. Path rules narrow a level under a path, never widen it; the most specific rule naming the principal wins. Every value goes into the Datalog as a parameter, never into its text.

## Requires

- `@statewalker/webrun-biscuit`: [Biscuit](https://www.biscuitsec.org/) tokens and Datalog.
- Any JavaScript runtime: no host API.

## Use

```ts
import { asAgent, authorize, bearer, issueToken, pathAccess } from "@statewalker/core.access";

const token = issueToken(secretKeyHex, "alice"); // at the edge, signed with the root key
const agent = asAgent(token, "assistant"); // runs only commands exposed to agents

// in the app runtime: the facts of one request, deny by default
const user = authorize(bearer(request), publicKeyHex, {
  runtime: "alice/notes",
  owner: "alice",
  operation: "run",
  needs: "read",
  command: { id: "system.files/read", access: "read", expose: ["agent"] },
  rights: { bob: "read" },
});

const access = pathAccess([{ path: "resource://notes/private", mode: "hidden", role: "viewer" }], {
  user: "bob",
  level: "read",
});
access("resource+html://notes/private/plan.md"); // "hidden"
```

## Test

Node only, `pnpm test`:

- `tests/access.test.ts`: tokens expire and are tied to their key, the bearer's two places, `authorize` by owner and access list, attenuation, a later block that cannot grant, revocation of a token and those narrowed from it, `authorizeProfileWrite`.
- `tests/agents.test.ts`: an agent's token names its agent and keeps its user; rules for agents and fragments' default rules only narrow, and an agent never exceeds its user; an agent runs only commands exposed to agents.
- `tests/paths.test.ts`: roles and teams (a team as owner or in the access list, a team claimed late counts for nothing), path rules (the most specific wins and never widens, a view URI is its resource's), redaction.
- `tests/covers.test.ts`: `covers`.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Model**, layer 1 of 8: the fragment format, tokens, the registry, the workspace and rights; no host, no UI.

- Builds on: nothing.
- Used by: [`core.app-runtime`](../core.app-runtime), [`core.edge`](../core.edge), [`core.host.browser`](../core.host.browser), [`core.host.node`](../core.host.node), [`core.host.workerd`](../core.host.workerd), [`core.page.browser`](../core.page.browser), [`devkit.app-shell.node`](../devkit.app-shell.node), [`org.statewalker.assistant`](../../fragments/org.statewalker.assistant), [`org.statewalker.build`](../../fragments/org.statewalker.build), [`org.statewalker.doc-versions`](../../fragments/org.statewalker.doc-versions), [`org.statewalker.file-sync`](../../fragments/org.statewalker.file-sync), [`org.statewalker.git`](../../fragments/org.statewalker.git), [`org.statewalker.preview`](../../fragments/org.statewalker.preview), [`org.statewalker.search`](../../fragments/org.statewalker.search), [`org.statewalker.typescript`](../../fragments/org.statewalker.typescript), [`system.agents`](../../fragments/system.agents), [`system.files`](../../fragments/system.files), [`apps/files`](../../apps/files), [`apps/notes`](../../apps/notes), [`apps/sandbox`](../../apps/sandbox).
<!-- layer:end -->
