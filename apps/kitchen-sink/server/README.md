# The kitchen sink on a server

From a Linux server with Docker to the first person signed in, then how to copy and upgrade it.

It runs in a container of its own: people's scripts run in it, and such code can read all that the
container holds, its keys too. So let in only people you trust, and keep nothing else in it. The host
is CellB on Node: one process, which keeps everything in the volume `data`.

You need Docker with Compose, 4 GB of memory (6 GB while it is built), 10 GB of disk, and a domain name that points to the
server (here `kitchen.example.org`). For the pages of projects (the Preview, deployed sites, "Read as a website"), every
name below `s.kitchen.example.org` points there too: a DNS record `*.s.kitchen.example.org`.

## Install

**1. Build it.** This takes a few minutes, and longer on a slow processor. The address is part of the build.

```sh
git clone --depth 1 https://github.com/statewalker/statewalker-platform.git
cd statewalker-platform/apps/kitchen-sink/server
echo HOST=kitchen.example.org > .env
docker compose build
```

**2. Its keys and settings.**

```sh
docker compose run --rm app init /data/kitchen-sink https://kitchen.example.org
docker compose run --rm --entrypoint sh app -c 'sed -i \
  -e s/^SESSION_ZONE=.*/SESSION_ZONE=s.kitchen.example.org/ \
  -e s/^STATEWALKER_SCRIPTS=.*/STATEWALKER_SCRIPTS=on/ \
  /data/kitchen-sink/settings.env'
```

| Setting | Meaning |
| --- | --- |
| `SESSION_ZONE` | The domain of the projects' own pages. Empty: no Preview opens |
| `PUBLIC_ORIGIN` | The addresses of deployments opened to visitors, such as `https://{name}.sites.example.org`, best on another domain. They need a DNS record, a certificate and a block in the Caddyfile, as those of `SESSION_ZONE`. Empty: a deployment opens to nobody but its members |
| `TRUSTED_PROXIES` | The address (or the networks, `172.64.0.0/13`, by commas) of the web server in front, if it is neither on this machine nor on its private network. It is believed on where a visitor comes from |
| `STATEWALKER_SCRIPTS` | `on`: code of projects runs here: scripts, tests, Workers, Astro sites and fragments. `off`: none of it |
| `STATEWALKER_INSTALLS` | `on`: fragments can be installed from git repositories while it runs |
| `AUTH_SETUP` | `1`: while nobody has come yet, whoever opens the address first becomes the server's keeper |
| `AUTH_OPEN` | `1`: whoever opens the address may start without an invite, once the server has its keeper. No code of theirs runs here until a keeper trusts them in Settings > People. They have three applications and 200 MB, unless a keeper sets other limits. Set `AUTH_ARRIVALS=1` too, so that they can bring what they started in their browser. Not with `PRIVATE_NETWORK=1` |
| `AUTH_INVITES` | `1`: the owner of a workspace may invite people who are new to this server |
| `AUTH_ARRIVALS` | Who may move an application that runs in their browser to this server: `1`, everybody who has a name here, visitors included; or names, by commas. Empty: nobody |
| `PRIVATE_NETWORK` | `1`: it may call the machine's own network, for a model that runs there |

**3. Start it.** It answers on port 8090 of this machine after 10 to 30 seconds.

```sh
docker compose up -d
docker compose logs -f
```

**4. The web server in front.** Add the [Caddyfile](Caddyfile) to yours, with your address. The names below `s.` need a
wildcard certificate, which Caddy gets with the module and a token of your DNS provider.

If Caddy runs in a container too, the application joins a Docker network of the two, and nothing
else that its scripts should not reach. Write this file beside `compose.yaml`, then
`docker compose up -d`, and in the Caddyfile `kitchen-sink:8080` for `127.0.0.1:8090`:

```yaml
# compose.override.yaml
services:
  app:
    networks:
      default:
      proxy:
        aliases: [kitchen-sink]
networks:
  proxy:
    external: true
    name: <the network Caddy is on>
```

**5. The first person.** Open the address as soon as the server answers: whoever does so first
chooses a name, creates a passkey and becomes the keeper of the server. Nothing else checks who that
is. To be sure of it on a public address, write `AUTH_SETUP=0` in `settings.env` before the first
start, and make a link for yourself:

```sh
docker compose run --rm app invite /data/kitchen-sink ann --keeper
```

It works once, for seven days. The same command names a keeper on a server that has people already:
they open the link in the browser they use.

The keeper invites the others in Settings > People. Without `--keeper`, the command
invites somebody too. Add `--recover` for somebody who lost their key and has no passkey: they keep
what others shared with them.

## Back up

The server stops for the copy, which holds everything: keep it as secret as the server.

```sh
docker compose stop
docker compose run --rm app backup /data/kitchen-sink /data/copy.tar.gz
docker compose cp app:/data/copy.tar.gz ./kitchen-sink-$(date +%Y%m%d).tar.gz
docker compose run --rm --entrypoint rm app /data/copy.tar.gz
docker compose up -d
```

## Upgrade

Back up, then build the new version and start it. The volume stays.

```sh
git pull
docker compose build && docker compose up -d
```

## Limits

- One process on one machine: while it restarts, for 10 to 30 seconds, nobody can work.
- The container can reach the internet. `PRIVATE_NETWORK=0` keeps requests of the workspaces off
  your own network, but not the code of a script that means harm.
