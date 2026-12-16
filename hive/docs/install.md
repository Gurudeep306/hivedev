# Install Hive

Hive is one program (server + web app) and one database file. Pick the way that suits you. All of them are free
apart from the machine you run it on.

## Docker (any computer or server)

```bash
git clone https://github.com/gurudeep306/hivedev.git
cd hivedev/hive
docker compose up -d
```

Open <http://localhost:4100>. The first screen asks for a **setup code**; find it with:

```bash
docker compose logs hive | grep -i "setup code"
```

On a server with a domain name, let Caddy add HTTPS (ports 80 and 443 must be open):

```bash
HIVE_DOMAIN=hive.example.com HIVE_ORIGIN=https://hive.example.com docker compose --profile https up -d
```

- Your data (database, instance key, backups) lives in the `hive-data` volume. Keep it and you keep your Hive.
- Update: `docker compose pull && docker compose up -d` once images are published, or `docker compose up -d --build`
  from a newer checkout.
- `HIVE_ORIGIN` must be the exact address people open: passkeys are tied to it.

## One Ubuntu server, updating itself

On a fresh Ubuntu 22.04/24.04 server with a domain pointing at it:

```bash
curl -fsSLO https://raw.githubusercontent.com/gurudeep306/hivedev/claude/youthful-darwin-wijb7u/hive/deploy/setup.sh
sudo DOMAIN=hive.example.com bash setup.sh install
```

It installs Hive behind Caddy (automatic HTTPS) and checks for a new version every 5 minutes. Each update is built
next to the running one and the database is backed up first; if the new version doesn't start, Hive goes back to the
previous one by itself. `sudo bash setup.sh status` shows what's running.

## Azure

Follow [the Azure guide](../../docs/hive/AZURE-GUIDE.md). It creates the server from Cloud Shell and runs the
installer for you.

## Afterwards

Go to [First steps](first-steps.md).
