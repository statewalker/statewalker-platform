# @statewalker/core.access

Tokens and the authorizer of the platform, on [Biscuit](https://www.biscuitsec.org/) through
`@statewalker/webrun-biscuit`.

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

A session token says who its user is and when it expires. Its holder can narrow it with more
blocks (`attenuate`): an agent's token, a peer's grant. A later block adds checks but never rights,
because the authorizer trusts only the first block and its own facts.

`authorize` verifies the token (401 if it is missing, forged, expired or revoked) and decides the
request (403 if refused). The owner holds `admin` on their own runtime; anyone else holds what the
runtime's access list gives. `authorizeProfileWrite` lets only the owner's own token write their
profile. `revocationId` gives the id that revokes a token and every token narrowed from it.

Every value goes into the Datalog as a parameter, never into its text.

**Roles and teams.** The access list names users and teams by role: owner (`admin`), editor
(`write`), viewer (`read`); `levelOf` and `roleOf` convert. A token's first block may name its
user's teams (`issueToken(key, "carol", { teams: ["staff"] })`, from the identity layer); a team
owns a runtime or holds a role in one like a user, and a team claimed in a later block counts for
nothing. `memberLevel` gives a user's level from the owner and the access list.

**Path rules** (`PathRule`: a URI or a glob, `hidden` / `read` / `write`, for a user or team, a
role, or everyone) narrow a level under a path, never widen it; the most specific rule naming the
principal wins. `pathAccess(rules, subject)` compiles them once into a predicate, so a listing
costs a JavaScript test per entry. `redact(value, visible)` is the safety net the app runtime runs
over what leaves it: a URI the principal may not read is dropped from lists and keys, nulled in
fields, and a value that is one is gone.

```ts
const access = pathAccess([{ path: "resource://notes/private", mode: "hidden", role: "viewer" }], {
  user: "bob",
  level: "read",
});
access("resource+html://notes/private/plan.md"); // "hidden"
redact({ uris: ["resource://notes/a.md", "resource://notes/private/b.md"] }, (u) => access(u) !== "hidden");
// { uris: ["resource://notes/a.md"] }
```

The app runtime that uses it is `apps/platform-model` (`src/hosts/edge.ts`,
`core.app-runtime runtime-cell.ts`). The package is private until its first release is decided.
