# The Chat on a server

From an empty Linux server to the first person signed in, then how to copy, restore and upgrade it.

**The host is CellB on Node**: one Node process on one machine. It runs everything the Chat has,
agents and long jobs included, it needs no account with a cloud provider, and all it keeps is in one
folder. Caddy stands in front of it and does HTTPS.

You need a server with Ubuntu 24.04 or Debian 13, 4 GB of memory, root access, and a domain name that points to it
(here `chat.example.org`), with ports 80 and 443 open. Run the commands as root.

## Install

**1. The programs.** Node 24 goes in its own folder; the application gets a user of its own.

```sh
apt-get update && apt-get install -y git curl xz-utils ca-certificates caddy
version=$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep -o 'node-v[0-9.]*-linux-x64.tar.xz')
curl -fsSLO "https://nodejs.org/dist/latest-v24.x/$version"
curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep "$version" | sha256sum -c
mkdir -p /opt/node24 && tar -xJf "$version" -C /opt/node24 --strip-components=1
useradd --system --create-home --home-dir /opt/statewalker statewalker
install -d -o statewalker -g statewalker -m 700 /var/lib/statewalker
```

On an ARM server, write `linux-arm64` for `linux-x64`.

**2. The application.** Each release has a folder of its own, and `current` names the one that runs.

```sh
su statewalker -s /bin/bash
export PATH=/opt/node24/bin:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
cd /opt/statewalker
release=$(date +%Y%m%d-%H%M)
git clone --depth 1 https://github.com/statewalker/statewalker-platform.git "$release"
cd "$release"
corepack pnpm install --frozen-lockfile
corepack pnpm --filter "@statewalker/chat.app^..." run build
cd apps/chat
corepack pnpm model     # optional: search by meaning, 67 MB
corepack pnpm build
node scripts/server.ts prepare
ln -sfn "/opt/statewalker/$release" /opt/statewalker/current
exit
```

**3. The installation.** `statewalker-chat` is the command that the rest of this guide uses; it runs as
`statewalker`. Here it makes the installation's keys and settings:

```sh
install -m 755 /opt/statewalker/current/apps/chat/server/statewalker-chat /usr/local/bin/
statewalker-chat init /var/lib/statewalker/chat https://chat.example.org
```

`/var/lib/statewalker/chat/settings.env` holds the settings. Its secret key signs everybody in, so nobody
else may read it. Restart the service after a change.

| Setting | Meaning |
| --- | --- |
| `ADDRESS`, `AUTH_HOST` | The address people open, and its host name. Change both together |
| `PORT` | The port on this machine that Caddy passes requests to |
| `AUTH_INVITES` | `1`: the owner of a workspace may invite people who are new to this server. `0`: only the server's keepers do, as in step 5 |
| `AUTH_SETUP` | `1`: while nobody has come yet, whoever opens the address first becomes the server's keeper |
| `AUTH_OPEN` | `1`: whoever opens the address may start without an invite, once the server has its keeper. No code of theirs runs here until a keeper trusts them in Settings > People. Their storage has no limit yet. Not with `PRIVATE_NETWORK=1` |
| `AUTH_ARRIVALS` | Who may move an application that runs in their browser to this server: `1`, everybody who has a name here; or names, by commas. Empty: nobody |
| `PRIVATE_NETWORK` | `1`: the Chat may call this machine and its network, for a model that runs there. `0`: public addresses only |

**4. The services.** Write your own address in the `Caddyfile`.

```sh
cd /opt/statewalker/current/apps/chat/server
cp statewalker-chat.service /etc/systemd/system/
sed 's/chat.example.org/<your address>/' Caddyfile > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now statewalker-chat
systemctl reload-or-restart caddy
```

`journalctl -u statewalker-chat` shows what the server says.

**5. The first person.** Open the address as soon as the server answers: whoever does so first
chooses a name, creates a passkey and becomes the keeper of the server. Nothing else checks who that
is. To be sure of it on a public address, write `AUTH_SETUP=0` in `settings.env` before the first
start, and make a link for yourself:

```sh
statewalker-chat invite /var/lib/statewalker/chat ann --keeper
```

It works once, for seven days. The same command names a keeper on a server that has people already:
they open the link in the browser they use.

The keeper invites the others in Settings > People. They choose the model and its key
in Settings, and let their team in to a workspace in View > Team. A keeper gives a new link to
somebody who lost the browser that held their key. So does this command, for a keeper too:

```sh
statewalker-chat invite /var/lib/statewalker/chat ann --recover
```

They keep what others shared with them. To need no such link, people can add a passkey or a second
device in Settings > You.

## Back up

The server stops for the copy, which is then compared with the installation:

```sh
install -d -o statewalker -g statewalker -m 700 /var/backups/statewalker
systemctl stop statewalker-chat
statewalker-chat backup /var/lib/statewalker/chat /var/backups/statewalker/chat-$(date +%Y%m%d-%H%M).tar.gz
systemctl start statewalker-chat
```

Keep a copy on another machine too. It holds everything, so keep it as secret as the server itself:

| In the copy | Not in it |
| --- | --- |
| Files stored in the workspaces, chats, wiki answers and sites, indexes, settings, members and rules | Files of storages elsewhere (S3, a folder of somebody's computer): only how to reach them |
| The vaults, sealed: each still needs its owner's password or passkey | The passwords and passkeys |
| The people and the public keys they sign in with, invites and the server's own key | The people's own keys, which stay in their browsers |

`exportRuntime` of the [HTTP API](../../../docs/reference/http-api.md) is not a backup: it gives one
workspace's configuration and stored files, to make another one from. It leaves out the
members, chats, vault and people.

## Restore

On a new server, first do the installation without `statewalker-chat init` and step 5 (the service fails
until there is an installation to start), then bring the copy there and give it to the Chat's user:

```sh
install -d -o statewalker -g statewalker -m 700 /var/backups/statewalker
install -o statewalker -g statewalker -m 600 <copy>.tar.gz /var/backups/statewalker/
```

On every server:

```sh
systemctl stop statewalker-chat
mv /var/lib/statewalker/chat "/var/lib/statewalker/chat-before-$(date +%Y%m%d-%H%M)"   # if there is one
statewalker-chat restore /var/backups/statewalker/<copy>.tar.gz /var/lib/statewalker/chat
systemctl start statewalker-chat
```

People sign in as before. Owners open their vault again before their team can use the model, as after
every start of the server. Remove the `chat-before-…` folder once you are satisfied.

## Upgrade

1. Build the new release beside the present one: step 2 of the installation without its `ln` line. The
   server still runs.
2. [Back up](#back-up), without the last line: the server stays stopped.
3. Switch, and start:

   ```sh
   ln -sfn /opt/statewalker/<new release> /opt/statewalker/current
   systemctl start statewalker-chat
   ```

**Going back**, when the new release fails: stop the server, point `current` at the previous release, and
[restore](#restore) the copy made in step 2, because an older release may not read what a newer one has
written. What people did in between is only in the `chat-before-…` folder.

## Limits

- One process on one machine: while it restarts, for about 15 seconds, nobody can work.
- "Read as a website" of a site needs an address of its own for each site, which this guide does not set up.
