# Hive

A private workspace, open only to its owner:

- **Chat** with Claude or any OpenAI-compatible model, with saved conversations.
- **Projects**: your GitHub repositories, with their files, open pull requests and CI.
- **Agent sessions**: Claude works on a repository through tools. Its edits stay
  in Hive until you review the diff and press **Open pull request**.

## Privacy

- One owner account. Nobody else can sign up. The owner is created in the
  browser once, with the `SETUP_CODE` set on the server.
- Passwords are hashed with scrypt; API keys and the GitHub token are encrypted
  with `HIVE_SECRET` (AES-256-GCM) and never sent back to the browser.
- Pages ask search engines not to index them.

## Run locally

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

For development, run `npm run dev` and `npm run web:dev` (http://localhost:5173).
Tests: `npm test`.

## Settings (environment variables)

| Variable | |
|---|---|
| `HIVE_SECRET` | Required in production. 32+ random characters. Encrypts stored keys; keep it safe and don't change it. |
| `SETUP_CODE` | Required in production to create the owner account. |
| `PORT` | Default 3000. |
| `DATA_DIR` | Where the SQLite database lives. Default `./data` (`/data` in Docker). |
| `TRUST_PROXY` | Number of proxies in front (default 1 in production). |
| `HIVE_AGENT_MAX_STEPS` | Agent steps before it pauses. Default 60. |

## Deploy on a server that already runs another site

On the server (Docker installed):

```bash
git clone https://github.com/Gurudeep306/hivedev.git && cd hivedev/app/deploy
cp hive.env.example hive.env && nano hive.env
docker compose up -d --build
curl http://127.0.0.1:3100/healthz
```

Then point the domain at it with the web server already on the machine:
`deploy/nginx-hivedev.conf` (plus `certbot` for HTTPS) or `deploy/Caddyfile.snippet`.
At the domain registrar, add an **A record** for `hivedev.in` (and `www`) with
the server's public IP.

Back up the `hive-data` Docker volume: it holds everything.

## GitHub token

Create a fine-grained personal access token with access to the repositories you
want and these repository permissions: Contents (read and write), Pull requests
(read and write), Checks (read), Metadata (read).
