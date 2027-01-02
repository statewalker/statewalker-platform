---
description: "Every address of a runtime over HTTP, WebSocket and MCP, how to sign in, and how errors are answered."
---

# HTTP API

Every host answers the same addresses, through `edge` of [`@statewalker/core.host`](../../packages/core.host/README.md).

## Signing in

A request carries a session token: `Authorization: Bearer <token>`, or `?token=` in a WebSocket's address. In any other address the token is ignored: a link must not open anything as its reader. A request for a runtime without a valid token gets a 401. The runtime then decides what the user may do: 403 when it is not allowed, 404 for something hidden from them. The runtime gets the token narrowed to itself, so it cannot use a caller's token at another runtime. A sealed token cannot be narrowed: a 401.

A person signs in with a key, not a password. Their browser makes the key pair and keeps it; the host knows the public key only, under the person's name.

1. The host's keeper makes an invite link for a name: `AUTH_SECRET_KEY=… statewalker-invite alice https://app.example.org`. The host's `AUTH_HOST` names the same address, `app.example.org`. The link works once, for seven days (`--days`). A new host needs none for its first person: see [The first visitor and the keepers](#the-first-visitor-and-the-keepers).
2. The person opens the link. Their browser makes a key and takes the name with it.
3. From then on, the page signs in by itself with that key.

A person who lost their only browser needs a new link, made with `--recover`: the new key then replaces all the old ones, and what others shared with them stays theirs. To give a name to somebody else, use `--reassign`: they get nothing that was shared with the person before. A person creates runtimes only under their own name.

The page does this with three requests. Another client can do the same with [`@statewalker/httpeers-person`](https://github.com/statewalker/httpeers/tree/main/packages/httpeers-person) for the key and `proofOf` of `@statewalker/core.sdk/access/sign-in` for the signature:

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/challenge` | none | `{ challenge }`, good for one minute and one use |
| `POST /auth/enroll` | `{ invite, person, challenge, signature }` | `{ name, token }`; a 422 when the key is, or was, another person's: ask again with a new key |
| `POST /auth/sign-in` | `{ name, person, challenge, signature }` | `{ name, token }` |

`person` is the public key, in base64url. A refusal is a 401 that does not tell whether the name exists; an invite already used, or a name already taken, is a 409. The browser needs `https:`, or an address on the same machine. A session token lasts one hour.

To try it on your machine, start an application with `INVITE=alice pnpm serve`: it prints the link.

On a development host (`AUTH_DEV` is `"1"`), `POST /auth/dev-login` with `{ "user": "alice" }` returns `{ "token": "…" }`. A name has lowercase letters, digits and hyphens. A build made for a deployment does not have this route, whatever `AUTH_DEV` says.

A platform that runs in the browser tab (`?host=browser`) needs no login: the tab holds its key, and only its own page can call it.

### Several devices for one person

A person can open their name on up to 20 devices. Each has a key of its own, which never leaves it. In Settings > You, a person links a device, sees the list and removes one:

1. The first device asks for a link and shows it, also as a QR code. It works once, for ten minutes.
2. The new device opens the link. Both devices then show the same six digits.
3. The person says yes on both. Only then does the new key open the name.

If a second device opens the same link, the link ends and nobody is added. A browser that opens the name already, but used another one since, takes it back with a link and compares nothing. A new device whose page closes before the end goes on where it was when it is opened again.

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/devices` | `{ name }` and a proof | `{ devices: [{ key, label, added?, seen? }], passkeys: [{ id, label, added, used? }] }` |
| `POST /auth/devices/remove` | `{ name, device }` and a proof | what `/auth/devices` gives; a 409 for the only device, unless a passkey is left |
| `POST /auth/link` | `{ name }` and a proof | `{ link, ticket, expires }` |
| `POST /auth/link/open` | `{ name, link, device, label? }` and the new key's proof | `{ ticket }` |
| `POST /auth/link/state` | `{ name, ticket }` | `{ state, code?, device?, confirmed? }` |
| `POST /auth/link/answer` | `{ name, ticket, yes }`; for the first device's yes also `device` and a proof | the same as `/auth/link/state` |

A proof is `{ person, challenge, signature }`, made as for signing in, with the purpose `device` and what `deviceSubject` of `@statewalker/core.sdk/access/sign-in` gives. `deviceLink` turns `link` into an address.

- **Access lists do not change.** A person is known by their first key, whichever device they use.
- **A removed device** cannot sign in again. A session it has open lasts until its token ends, one hour at most.

### Passkeys

A passkey lets a person sign in on a new browser, without an invite and without another device at hand. They add one in Settings > You. Their phone or password manager keeps it, and the sign-in page offers it.

The browser's own key still signs it in each time. The passkey vouches for that key once:

1. The new browser makes a key and asks the host for a challenge.
2. The person chooses a passkey. It signs `passkeyChallenge` of `@statewalker/core.sdk/access/passkey`: the host, the new key and the challenge. So what it signed lets no other browser in.
3. The host checks it and adds the new key to the person's devices. The browser signs in with that key.

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/passkeys/add` | `{ name, id, publicKey, algorithm, label? }` and a device's proof | what `/auth/devices` gives |
| `POST /auth/passkeys/remove` | `{ name, passkey }` and a device's proof | what `/auth/devices` gives |
| `POST /auth/passkeys/open` | `{ name, id, device, label?, challenge, clientData, authenticatorData, signature }` | `{ name }`; a 401 for anything that does not match |

- **One address.** A passkey belongs to the host's name, `AUTH_HOST` without its port. On another address it does not work, and an address made of numbers has none. It needs https, except on `localhost`.
- **Removing one** ends its use. The browsers it let in stay signed in: remove them under Your devices.
- **A recovery** removes every passkey of the name.
- **Twenty devices** may open a name. When a passkey lets one more in, the one not used for longest leaves.

### The first visitor and the keepers

On a new host with `AUTH_SETUP` set to `"1"`, as the `init` command of a server writes it, the first visitor sets the host up: they choose a name, their browser makes its key, and they add a passkey. They become the host's **keeper**. `/.well-known/host.json` says `auth.setup` while nobody has come yet.

Nothing checks who the first visitor is, so open a new server as soon as it runs. Once anybody has come, by this way or by an invite, the host refuses it for good. A first visitor who is cut off (the server stops, the answer is lost) goes on in the same browser, and nobody else can take their place; if that browser is lost, `statewalker-invite <name> <address> --keeper` lets them in. A host that had people before it kept this list must not set `AUTH_SETUP`; an installed server with names in its `names.txt` leaves it out by itself.

Keepers see the people of the host in Settings > People. They invite others, as keepers too, end an invite that waits, give a new link to somebody who lost their key, and block somebody. On a host that has people already, `statewalker-invite <name> <address> --keeper` makes a link whose person becomes a keeper: somebody who has that name opens it in their own browser.

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/setup` | `{ name, person, challenge, signature, label? }`, signed as an enrolment of `setupSubject(name)` | `{ name, token, keeper }`; a 409 once somebody has come |
| `POST /auth/people` | `{ name, ask, about? }` and a device's proof, for `deviceSubject(ask, name, about)` | `{ people, invites, invite? }`; a 403 for who is no keeper |

`ask` is one of `people` (the list), `invite-person`, `invite-keeper`, `renew-person`, `make-keeper`, `unmake-keeper`, `block`, `unblock` and `trust`, `about` a name, `limits` ([storage and use](#storage-and-use)), one of [what cleans up](#finding-and-cleaning-up), or `end-invite`, about an invite's id. The reply of those that make a link (`invite-person`, `invite-keeper`, `renew-person`) has `invite`, for `inviteLink`.

- **Blocking** ends within the hour: a session that is open lasts until its token ends, and so do an agent's tokens made from it. What the person made stays as it is: their workspaces, their schedules, and what they opened to visitors. The links made for that person, and those they made for others, stop working at once. Nobody comes back with a passkey, another device or any link, one of `statewalker-invite` included, until a keeper lets them in again. The links a keeper made end too when they are no keeper any more.
- **The last keeper** cannot be blocked nor lose the role (409).
- **A keeper opens nobody's workspace** by being one. But a new link for a name lets whoever opens it in as that person, so a keeper could use one, as whoever runs the server could. The person would notice: their own browsers stop working.
- **On a host that had people before**, each comes on the list with their next sign-in.

### Entering without an invite

With `AUTH_OPEN` set to `"1"`, whoever opens the page may start at once: the browser makes a key, and the host gives it a name that nobody else ever gets, such as `quiet-harbour-k3f9x2`. The name is made from the key, so the browser, which makes it the same way, calls itself so before it ever asks a host. `/.well-known/host.json` says `auth.enter`. A new host waits for its first keeper before it opens.

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/enter` | `{ person, challenge, signature, label? }`, signed as an enrolment of `ENTER` | `{ name, token, visitor }`; for a key that has a name already, that name. A 403 where the host is not open, a 429 when too many came |

- **A visitor is not trusted** until a keeper says so in Settings > People (`trust`, about their name). Until then no code that people write or choose runs for them on the host: scripts, tests, site builds, Workers and installed fragments. They open no public address, invite nobody to the host, and bring [no more than they have room for](#what-a-browser-brings). They can be an editor or a viewer of somebody else's, not an owner. All this holds in other people's applications too, where a visitor was given access. A passkey does not change it, since anybody can make one. Code that runs by itself in an application, on a schedule or after a file changed, runs for its owner: who lets somebody change their files lets them change that code.
- **An application that is moved here** keeps its access list, but an owner in it whose key has no name here yet becomes an editor.
- **Everybody else is trusted**: a keeper, or somebody a keeper let invite people, brought them in.
- **Folders of the server** are for its keepers, in applications they own, since such a folder may hold the server's own files and its key. Whoever the keeper gives access to the application reads it there. Nobody else mounts one, trusted or not, and one that somebody else mounted before no longer opens: `storage-refused`, reason `untrusted`. A host with the development sign-in (`AUTH_DEV`) has no keepers and opens them for everybody.
- **Ten new visitors an hour** may come from one network address (for IPv6, one network of 64 bits), and 500 a day to the host. Those who have a name come back at any time. Behind a web server that is not on this machine or its private network, name it in `TRUSTED_PROXIES`, or all visitors count as one.
- **Limits**: a visitor has three applications and 200 MB for all of them together, everybody else on an open host 20 applications and 2 GB, and a keeper no limit ([storage and use](#storage-and-use)). Nobody's applications are removed by themselves.

#### What a browser brings

Somebody can start in their browser alone (`?host=browser`), without an account and without a network, and move an application to a host later. It keeps its ID, its files and its jobs half done.

- **Who owns it.** In the browser it belongs to the name made from the browser's key. `/auth/enter` gives a visitor that same name. Who has another name on the host signs in with `own: true` in the body: the name of the key is then added to theirs, as one of `also`, if nobody else has it.
- **Who may bring it.** Whoever `AUTH_ARRIVALS` lets, visitors included. Their limits hold for what they bring: a host refuses an application that is larger than the room that is left, and one more than they may have.
- **What does not run there.** The code of a visitor's application waits for a keeper's trust like any other of theirs. It comes along, and runs in the browser again when they take it back.

#### A visitor who signs in

A visitor who has a name on the host already signs in with its passkey, from Settings > You. What they made as a visitor, and what others shared with them, is then theirs under that name, on all their devices.

- **The reply** of `/auth/passkeys/open` and of every sign-in has `also`, the visitors' names that are this person's, and once `added`, the one that just was. The page names the applications that came with it.
- **The visitor's name ends.** It opens nothing and is never given again, and `/auth/enter` refuses its key with a 422. The applications keep their address, which starts with it, and lists show the person as their owner.
- **Only a visitor with one device and no passkey** is added. Anybody else can come back as who they are, so they stay a person of their own. A person can have 20 such visitors.
- **What does not come along**: the visitor's saved keys stay in the vault under the name that ended. Code that runs in those applications runs as the person's, but the folders of the server open only in applications a keeper made under their own name. An application with a visitor's address can't be moved to a browser.
- **To undo it**, delete the applications that are not yours. Signing in on a browser that somebody else used adds what they made there.

### Storage and use

The host counts what each application uses, by day (UTC). Its owner sees it in Settings > Storage and use, and over `GET /applications/use`:

| Measure | What is counted |
| --- | --- |
| `bytes` | The size of its databases, files kept in them included; of a day or a month, the most it held |
| `requests` | Calls of its API, and messages from its pages |
| `received`, `sent` | What went over its pages' connections, and files read and written over HTTP. Near the true number of bytes, not exact |
| `minutes` | Minutes in which it did anything |
| `rowsRead`, `rowsWritten` | Rows of its databases, as SQLite counts them |
| `modelTokens` | Tokens of language models that its assistant read and wrote |

- **When.** An application tells the host within half a minute of being used, so the last numbers come a little late. What it did before the host was stopped by force may be missing.
- **A day that is over is not changed any more.** An application that is deleted for good stays counted, without its name.
- **Not counted**: folders and storages elsewhere (S3, a folder of the server, a folder of a person's computer), the files that installed fragments keep in databases of their own, and processor time.
- **The limits** hold for all applications of a person together, with those that were deleted and can be restored. A keeper sets others with `POST /auth/people`, `ask` `limits` and `about` as JSON: `{"visitor":{"applications":3,"storage":209715200},"person":{}}`. What has no number has no limit. On a host where people come by invite only, there is no limit until a keeper sets one. Every reply of `/auth/people` has the `limits` that hold.
- **A full storage** takes no files or other contents: `storage-refused`, reason `full`. Reading and deleting still work, and make room at once.

### Finding and cleaning up

A keeper does this in Settings > People, which asks with `POST /auth/people`. `about` is the JSON in the table, except for `delete-person`. Each entry of `people` has the person's `applications`, `bytes`, `keys`, and `used`, when they or anybody in their applications were here last.

| `ask` | `about` | What it does |
| --- | --- | --- |
| `applications` | `{ "search": "harbour", "from": 0 }` | Everybody's applications, by name, ID or person, 50 at once: `found`, with `applications`, `total` and `bytes` |
| `delete-application` | `{ "id", "forGood" }` | Deletes one. With `forGood` at once, else its owner can restore it during `restorableDays` |
| `delete-person` | a name | Deletes the account for good: its applications, its keys, and its access to those of others |
| `remove-key` | `{ "person", "key" }` | Ends one key of a person |
| `clean-up` | `{ "days": 90, "now": true }` | Deletes the visitors who did nothing for so many days, with what they made, 200 at once. Not those who share an application of theirs with somebody who was invited, is trusted or has a passkey. Without `now` it only lists them: `idle` |
| `clean-nightly` | `{ "days" }`, or `null` for never | The same, every night at 03:00 UTC: `cleanAfter` in the reply |

- **Only visitors are cleaned up**: who has signed in, was invited or is trusted stays, however long they are away.
- **A session that is open** lasts until its token ends, at most an hour. It opens none of what was deleted, makes nothing new, and nobody gets the name until then. Invites to the name from before it was deleted, used or not, work no more.

### Inviting people to a runtime

With `AUTH_INVITES` set to `"1"`, whoever owns a runtime can bring new people in to the host, from View > Team. Without it, only the host's keepers can.

| Request | Body | Reply |
| --- | --- | --- |
| `POST /auth/invite`, with an owner's token | `{ runtime, name, role, days? }`: `owner`, `editor` or `viewer`; 1 to 30 days, 7 by default | `{ id, name, expires, invite }` |
| `POST /auth/invited` | `{ invite }` | `{ name, runtime?, by?, level?, state }`; also for an invite of a keeper, without `runtime` |
| `POST /auth/decline` | `{ invite }` | `{ state }` |

`inviteLink` of `@statewalker/core.sdk/access/sign-in` turns `invite` into a link. Whoever opens it first takes the name and gets the role on that runtime.

- **Who can make one.** Only an owner with their own session token. A token narrowed in any way, such as an agent's or the one a runtime receives, is refused with a 403.
- **What the runtime keeps.** Who was invited, by whom, and what became of it, but never the invite itself. An owner reads this with `api/invites` and ends an invite with `api/cancelInvite`.
- **When it stops working.** After its days, once it is used, declined or cancelled (410), once the same person joins with another link or loses their access here (410), or when its maker is no longer an owner. A name already taken is a 409: share with that person instead.

### Sharing with a person

An access list and a path rule hold a person's public key, written `key:<public key>`, not their name. `share` and `setRules` accept a name and look the key up, so a page shows names and nobody types a key. They accept a key too, for an editor or a viewer: a signed-in person finds theirs in `/.well-known/host.json`, in `caller.teams`.

- **A name nobody has yet** is refused with a 404. Send the person an invite link first. The name of a team is accepted once somebody in that team has tried to open the runtime.
- **After a recovery** (`--recover`), nothing changes: the name stands for the same person, with another key. A session of the lost browser lasts until its token ends, one hour at most.
- **After a name was given to somebody else** (`--reassign`), they have the runtimes under that name. What others shared with it ends: an administrator of each runtime shares with the name again, and the path rules set with `setRules` for that name then apply to the new key.
- **A key is the person of one name only**, also after it is lost or the name has gone to somebody else. A browser that takes a second name gets a new key for it. The one exception is [a visitor who signs in](#a-visitor-who-signs-in): their name ends, and its key opens the applications of the person they are now, until that person removes the device. Two names that had the same key in an earlier version: the first to sign in keeps it, and the other one needs a recovery link and is then another person. For a name made in an earlier version, this holds from its next sign-in. So when such a person has lost their browser, recover their name before you invite anybody new.
- **A path rule that still has a name**, such as one declared with a project, can only narrow what that person may do.

On a host whose people have no keys (a development host, a page that is its own host), an access list holds user names.

## A runtime's addresses

All are under `/runtimes/<user>/<name>/`.

| Request | Does |
| --- | --- |
| `POST api/<method>` | Calls a public method of the runtime. Body `{ "args": […] }`, reply `{ "value": … }` |
| `POST attach` | What a client needs to attach: its workspace as data |
| `GET content?uri=<uri>`, `PUT content?uri=<uri>` | Reads or writes a file's bytes, 100 MB at most in one request |
| `POST commands/<id>` | Runs a command exposed to `"http"`. The body is its arguments, the reply `{ "value": … }` |
| `<method> http/<fragment id>/<path>` | A command's own route. Its arguments come from the path, the query and the body; the reply is the value itself |
| `<method> fragments/<fragment id>/<path>` | A fragment's own `fetch`. Reading is enough for GET and HEAD, other methods need the right to write |
| `POST mcp` | The runtime as an MCP server |
| `GET .well-known/openapi.json` | The OpenAPI document of the commands this caller may run |
| `GET ws/runtime`, `ws/events`, `ws/storage` | WebSockets: views; the runtime's events; storages the page lends |

A request that is too long is answered with a 413, `{ error: { code: "too-long", message } }`: more than 32 MB of JSON (64 MB for `importRuntime`), or 100 MB of bytes.

A fragment's `fetch` never receives the caller's token or cookies, and cannot set cookies.

### Public methods

| Purpose | Methods of `api/<method>` |
| --- | --- |
| Commands | `run`, `commands`, `tools`, `tool`, `httpCommand`, `httpRoute`, `forward`, `openapi` |
| Reading the runtime | `describe`, `card`, `attach`, `clientModules`, `clientHalf`, `readContent`, `writeContent` |
| Its life | `create`, `removeRuntime`, `restoreRuntime`, `leaveRuntime`, `exportRuntime`, `importRuntime`, `upgrade` |
| Before a move to another host | `parts`, `canTake` ([what they answer](core.host.md#moving-to-another-host)) |
| Its fragments | `install`, `remove`, `upgradeFragment`, `consent`, `archives`, `uploadArchive`, `removeArchive` |
| Its name | `rename` (`[name]`, its owner only), and `listed` in what `describe` answers: `{ id, name }` |
| Who has access | `share`, `revoke`, `setRules` |

```sh
curl -s 127.0.0.1:8080/runtimes/alice/template/api/run \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"args":["org.statewalker.hello/greet",{"name":"Ada"}]}'
```

## The host's addresses

| Request | Does |
| --- | --- |
| `GET /.well-known/host.json` | The host's limits and routes, and how to sign in. With a token, also who you are and the runtimes you can reach |
| `GET /applications` | The [applications](#a-persons-applications) the token's person may open, the last used first: `{ applications, deleted, restorableDays }` |
| `GET /applications/use?month=2027-01` | [What the person's applications hold and used](#storage-and-use) in a month, this one by default |
| `GET /applications/<id>` | The one with this ID; 404 when they may not open it, or there is none |
| `POST /auth/challenge`, `/auth/enroll`, `/auth/sign-in` | Signs in with a person's key |
| `POST /auth/devices`, `/auth/devices/remove`, `/auth/link`, `/auth/link/open`, `/auth/link/state`, `/auth/link/answer` | Lists, removes and links the devices of a person |
| `POST /auth/setup`, `/auth/people` | The first visitor of a new host, and what its keepers ask |
| `POST /auth/enter` | Starts without an invite, on a host with `AUTH_OPEN` |
| `POST /auth/passkeys/add`, `/auth/passkeys/remove`, `/auth/passkeys/open` | Adds and removes a passkey, and lets a new browser in with one |
| `POST /moves/<runtime>/<move id>/receive`, `/open`, `/cancel` | Brings a running application from a browser. Needs `AUTH_ARRIVALS`, unless it was taken from this server; answered on CellB servers only |
| `POST /moves/<runtime>/<move id>/send`, `/hand-over`, `/state`, `/take-back` | Takes a running application into a browser, says who has it, and opens the server's copy again. For its owner; answered on CellB servers only |
| `POST /auth/invite`, `/auth/invited`, `/auth/decline` | Invites a person to a runtime. Making an invite needs `AUTH_INVITES` |
| `POST /auth/dev-login` | Signs in by name. Only with `AUTH_DEV`, in a development build |
| `POST /debug/<kind>/<method>` | Inspects a cell. Only with `DEBUG_API`; it checks no token, so never turn it on in public |

## A person's applications

Every app runtime of a host is in the host's list of applications, with an ID that never changes (12 letters and digits) and a name that its owner can change. The list is an index: each runtime still decides who may do what in it.

```json
{
  "id": "k3v9x0q2mz7a", "name": "Quiet Harbour",
  "runtime": "ann/notes", "kind": "org.statewalker.app.notes",
  "owner": "ann", "role": "owner", "mine": true, "others": 2, "members": ["bob", "cleo"],
  "created": 1798870000000, "used": 1798880000000
}
```

`role` is what the person who asks is in it: `owner`, `editor` or `viewer`. `mine` is true for its owner, who alone can delete it. `others` counts the other people who may open it, and an owner also gets their names in `members`. A page names the application it shows by this ID, `#app=k3v9x0q2mz7a`, so that its address stays the same whoever owns it.

The reply also has `deleted`, the person's own applications that they deleted and can still restore, each with `removed`, the time this ends, and `restorableDays`.

- **Deleting.** `removeRuntime` hides an application from everybody, and `restoreRuntime` brings it back during `restorableDays` (30, or the host's `RUNTIME_REMOVAL_DAYS`). `removeRuntime` with `{ "forGood": true }` deletes it with all its data at once, also one deleted before. Only its owner can.
- **Leaving.** `leaveRuntime` ends the caller's own access and changes nothing for the others. The owner cannot leave.

## Public addresses

What a fragment opens to people who have no account here, such as a [deployment](../../fragments/org.statewalker.deploy/README.md), has a host name of its own: `https://<name>.sites.example.org`. The host's `PUBLIC_ORIGIN` says which names these are, with `{name}` in the place of the first part.

- **Nothing of the platform answers there.** Every path is the site's, those of this page included, and a session token is worth nothing there. The site's own cookies and `Authorization` reach it unchanged, and a cookie it sets is kept to its own host name.
- **An address stays.** It is kept over releases and restarts. A name belongs to the runtime that took it until that runtime is erased, so nobody else gets it. A runtime has at most 100.
- **Where a visitor comes from** is the last address of `X-Forwarded-For`. The server in front writes it: one on the same machine or its private network, or one of `TRUSTED_PROXIES`: name there the networks of a service such as Cloudflare when it connects to the server with nothing between. With none in front it is the address of the connection, whatever the visitor wrote. So whoever connects from the private network itself is believed, and `wrangler dev` believes everybody.
- **Limits.** A request's body has at most 10 MB (413 above it), and there are no WebSockets (426).
- **A failure** says nothing of its reason. The host's log has it.

To have them, a host needs three things: a wildcard DNS record and a wildcard certificate for those names, `PUBLIC_ORIGIN`, and the binding `ADDRESSES` in the application's Worker. Take a domain apart from the workbench's: the sites on one domain are neighbours, and a script in one may set a cookie for all of that domain. On your own computer, `http://{name}.sites.localhost:8080` works with no set-up. An application that runs in a tab has none.

In a fragment: `PublicAddresses` (`url`, `take`, `free`) of core.sdk gives an address, and `provide(Visited, …)` answers there. The fragment checks who may open what.

## MCP

`POST mcp` speaks [MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28). The commands exposed to `"mcp"` are its tools.

- It answers `server/discover`, `tools/list` and `tools/call`. There is no session and no `initialize`: a client of an older version is told which version to use.
- Where the application has the assistant and the search, `tools/list` holds a few tools: those for everyday work with files, those that find commands (`find-commands`), and `run_command` (`{ command, args }`), which runs any command that was found. Access, approvals and questions are those of the command it runs. The list is without the schemas of the results. With `?tools=all` at the end of the address a client gets every command, with them; with `?tools=find` the short list. When it says neither, the person's setting `org.statewalker.assistant/outside-tools` decides (by default the short one). Every command can be called by its own tool name either way.
- `server/discover` carries the runtime's `instructions` for agents, when its application has a gate for them (the assistant's).
- Every request carries the protocol version and the client's capabilities in `_meta`, and the headers `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name`, which must agree with the body.
- The server presents itself as the application: its id, title and version.
- A tool has the command's title and its output schema. A result that is not an object is wrapped as `{ "result": … }`.
- A failed command is a result with `isError`, its message as text and `structuredContent: { code, data }`.
- A command that asks a question answers `input_required` to a client that supports elicitation. The client sends the answers with the `requestState` it was given.

## Errors

Every failure has one form:

```json
{ "error": { "code": "invalid-input", "message": "…", "data": { "problems": [{ "at": "/name", "message": "…" }] } } }
```

| Status | Code |
| --- | --- |
| 400 | `invalid-input`, for a command's arguments; `bad-request` for anything else |
| 401 | `unauthenticated` |
| 403 | `forbidden` |
| 404 | `not-found` |
| 405 | `method-not-allowed` |
| 422 | A code the command declares, with its data; `contribution-removed` for a command of a fragment that was removed |
| 500 | `internal`. For an error inside a command, the details are only in the host's log |

In code, `failureOf(body, status)` of core.sdk turns such a reply into a `CommandFailure` with `code`, `data` and `status`.

## Peers

A runtime can be reached through a mesh of peers when a fragment such as [`system.peers`](../../fragments/system.peers/README.md) allows the peer. Only the HTTP addresses of a runtime and `host.json` answer there: no WebSocket, no sign-in, no debug route.

A host that runs the edge in its own process passes the peer as the third argument of `edge(request, env, peer)`. A Worker cannot, so its host sends a signed header, `x-statewalker-peer`, made by `attestPeer`. It is valid for 30 seconds and for that request only. The edge removes the header from every request, and answers 401 to one that does not hold.

## Older addresses

These still answer for one release: `POST /api/runtime/<method>` with `{ name, args }`, `/api/runtime/content?name=…&uri=…`, `/ws/<kind>/<runtime>` (the runtime's id as one encoded segment, `alice%2Ftemplate`) and `POST /mcp/<user>/<name>`.
