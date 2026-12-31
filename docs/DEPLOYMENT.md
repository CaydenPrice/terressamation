# Deployment guide

Terressamation is a single Node.js process. You can run it with Node directly or with Docker Compose. This guide covers a safe self-hosted setup, backups, upgrades, and common problems.

**Read this first:** Terressamation is single-user. Production locks the studio UI and internal `/api` routes with one shared access key: set `TERRESSAMATION_ACCESS_KEY`, or use the generated `access-key.txt` in the data folder. Anyone with that key can edit workflows, run Code nodes with server privileges, and change settings, so keep it private. Public form, chat, and webhook links are open by design when a workflow is Live (webhooks can use header-token auth). For per-user accounts, SSO, or an extra layer, put it behind an authenticating reverse proxy and TLS, or keep it on a private network such as Tailscale or a LAN. Development mode (`npm run dev`) is open unless you set a key; never expose it.

## Option 1: Docker Compose (recommended for servers)

Files: [`Dockerfile`](../Dockerfile), [`docker-compose.yml`](../docker-compose.yml), [`.dockerignore`](../.dockerignore).

```bash
docker compose up --build -d
docker compose logs -f terressamation
```

Open <http://localhost:3000>. On first start Terressamation generates the studio access key at `/data/access-key.txt` inside the volume. Read it and enter it on the unlock screen:

```bash
docker compose exec terressamation cat /data/access-key.txt
```

To choose your own key, add `TERRESSAMATION_ACCESS_KEY=<long random value>` to `.env` before the first start.

The container:

- Builds the UI and runs the production server on port `3000`.
- Stores all state in the named volume `terressamation-data` mounted at `/data` (`TERRESSAMATION_DATA_DIR=/data`).
- Runs as the non-root `node` user.
- Has a healthcheck that calls `/api/health`.

Set an encryption key before the first start so credentials survive container or volume changes:

```bash
# .env next to docker-compose.yml
TERRESSAMATION_ENCRYPTION_KEY=$(openssl rand -hex 32)
```

Do not commit `.env`. If you leave the key unset, Terressamation generates `/data/secret.key` inside the volume. Back up the key and the volume together, and never change the key after saving credentials unless you are prepared to re-enter them: existing encrypted credentials cannot be decrypted without the original key.

Stop and remove the container while keeping data:

```bash
docker compose down          # keeps the volume
docker compose down -v       # WARNING: deletes the volume and all Terressamation data
```

### Without Compose

```bash
docker build -t terressamation .
docker run -d --name terressamation \
  -p 3000:3000 \
  -e TERRESSAMATION_DATA_DIR=/data \
  -e TERRESSAMATION_ENCRYPTION_KEY="your-long-random-secret" \
  -e TERRESSAMATION_ACCESS_KEY="your-studio-access-key" \
  -v terressamation-data:/data \
  --restart unless-stopped \
  terressamation
```

## Option 2: Node.js directly

Requires Node.js 20.19 or newer.

```bash
npm ci
npm run build
PORT=3000 TERRESSAMATION_DATA_DIR=/var/lib/terressamation TERRESSAMATION_ACCESS_KEY="your-studio-access-key" npm start
```

`npm start` runs `tsx server/index.ts --prod`, which serves the built frontend and API on one port. The server binds to `0.0.0.0`; restrict access with a firewall, a private interface, or a reverse proxy. If `TERRESSAMATION_ACCESS_KEY` is not set, production generates `<data folder>/access-key.txt` (mode `600`) on first start; read it there and enter it on the unlock screen. Only `/api/health` and the public trigger routes answer without the key.

The startup install includes `tsx` as a dev dependency. If you install production dependencies only, install `tsx` separately or run the server with a TypeScript runner of your choice so `npm start` still works.

Example systemd unit (`/etc/systemd/system/terressamation.service`):

```ini
[Unit]
Description=Terressamation automation studio
After=network.target

[Service]
Type=simple
User=terressamation
WorkingDirectory=/opt/terressamation
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=TERRESSAMATION_DATA_DIR=/var/lib/terressamation
EnvironmentFile=/etc/terressamation.env
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

Put `TERRESSAMATION_ENCRYPTION_KEY=...` and `TERRESSAMATION_ACCESS_KEY=...` in `/etc/terressamation.env` with mode `600`, owned by `terressamation`. Do not put secrets on the `Environment=` lines if the unit file is world-readable.

## Put it behind HTTPS and authentication

Terressamation's own access-key lock protects the studio in production. A reverse proxy adds TLS and, if you need it, per-user accounts or SSO. Use Caddy with basic auth or an SSO plugin, Nginx with `auth_basic` or `auth_request`, Traefik with forward auth, or an identity-aware proxy.

Caddy example:

```caddyfile
automation.example.com {
  basic_auth {
    admin $2a$14$REPLACE_WITH_HASH_FROM_CADDY_HASH_PASSWORD
  }
  reverse_proxy 127.0.0.1:3000
}
```

Generate the hash with `caddy hash-password`.

Nginx example:

```nginx
server {
    listen 443 ssl http2;
    server_name automation.example.com;

    ssl_certificate     /etc/letsencrypt/live/automation.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/automation.example.com/privkey.pem;

    auth_basic           "Terressamation";
    auth_basic_user_file /etc/nginx/.htpasswd;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
    }
}
```

Notes:

- **Raise proxy timeouts.** Runs are synchronous. HTTP Request nodes default to 20 seconds (max 120), Wait can pause up to 60 seconds, and pipelines add up. A 180-second read timeout avoids cutting off long runs.
- **Do not apply proxy auth to webhooks, forms, or chat unless you mean to.** If other services or the public must reach `/api/webhooks/*`, `/api/forms/*`, `/api/chat/*`, or the hosted `/forms/*` and `/chat/*` pages, exempt those paths from proxy auth. Keep `/api/v1/*` on API-key auth (Terressamation checks its own keys). The studio access key also guards internal `/api/*` routes; keep `/api/health` reachable for health checks.
- **Keep the original Host or send `X-Forwarded-Host`.** Studio writes compare the `Origin` host with the request host. Same-origin browser requests also send `Sec-Fetch-Site: same-origin`, which Terressamation accepts, so a proxy that rewrites `Host` does not break the UI. Scripts that send another `Origin` get `403`.
- **Keep host headers.** The production server serves static files and does not use the Host header for password resets or links, but set `Host` correctly for logs.
- **TLS:** terminate HTTPS at the proxy or load balancer. The Node server itself speaks HTTP.

## Backups

Back up the whole data directory (or Docker volume) plus the encryption key. The data is plain JSON, so backups are easy to inspect and copy while the server is stopped or between writes.

Docker volume backup example:

```bash
docker run --rm \
  -v terressamation-data:/data:ro \
  -v "$PWD:/backup" \
  alpine tar czf /backup/terressamation-data-$(date +%F).tar.gz -C /data .
```

Node install:

```bash
tar czf terressamation-data-$(date +%F).tar.gz -C /var/lib/terressamation .
```

Store `TERRESSAMATION_ENCRYPTION_KEY` (or `secret.key`) separately from the data backup if possible. A backup without the key cannot restore saved credentials. A generated `access-key.txt` is inside the data folder; back it up or set `TERRESSAMATION_ACCESS_KEY` so the studio key is not lost.

Restore:

```bash
docker compose down
# restore the archive into the volume, then:
docker compose up -d
```

Test a restore once on a throwaway data directory before you need it.

Files in the data directory:

| File | What it holds |
| --- | --- |
| `workflows.json` | Workflows and settings |
| `executions.json` | Latest 500 runs with inputs, outputs, logs |
| `credentials.json` | Encrypted credential records |
| `secret.key` | Generated encryption key, if no env key is set |
| `schedules.json` | Scheduler timestamps |
| `variables.json` | Instance variables |
| `versions.json` | Workflow version snapshots |
| `api-keys.json` | Hashed API keys and metadata |
| `access-key.txt` | Generated studio access key (mode `600`), when `TERRESSAMATION_ACCESS_KEY` is not set |

## Upgrades

1. Back up the data directory.
2. Read [`CHANGELOG.md`](../CHANGELOG.md) for breaking changes.
3. Get the new code and rebuild:

   ```bash
   git pull
   docker compose up --build -d
   # or: npm ci && npm run build && restart the service
   ```

4. Check `GET /api/health` and open Studio.

Keep your encryption key and data volume. Do not regenerate the key during an upgrade.

## Environment variables

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | Production port |
| `API_PORT` | `3001` | Dev API port |
| `TERRESSAMATION_DATA_DIR` | `./.data` | Set to `/data` in Docker |
| `TERRESSAMATION_ENCRYPTION_KEY` | generated key file | Set a long random value before first start; keep it stable |
| `TERRESSAMATION_ACCESS_KEY` | generated in production | Studio access key for the UI and internal API; required in production unless set here |
| `TERRESSAMATION_ALLOW_OPEN` | — | Set to `true` to run production without a studio access key (not recommended) |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Use `http://host.docker.internal:11434` from Docker on Docker Desktop, or the host's LAN address on Linux |
| `OLLAMA_MODEL` | `gemma4:e2b` | Default local model |
| `OPENAI_API_KEY` | — | Fallback key for OpenAI-compatible nodes without a saved connection |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Fallback base URL |
| `OPENAI_MODEL` | `gpt-4o-mini` | Fallback model |

In Docker Compose, pass extra variables in `environment:` or an `env_file:` entry. Never bake secrets into the image.

## Network and sandboxing

- Put the container on a private Docker network. Publish only to `127.0.0.1:3000` or your reverse proxy when possible: `ports: ["127.0.0.1:3000:3000"]`.
- Outbound HTTP from nodes has no allowlist. If workflows process untrusted input, restrict egress at the network layer (firewall, proxy, or container network policy) so a workflow cannot reach cloud metadata endpoints or internal admin services.
- The Code node runs in the Node process with container or host privileges. In Docker it gets the container's privileges, not the host's. Do not mount the Docker socket, host home directories, or extra writable volumes into the container.
- Do not run Terressamation as root. The provided image uses the `node` user.
- Form and chat links are public. Use long, unguessable paths and avoid putting sensitive data into public forms.

## Health, logs, and troubleshooting

- Liveness: `curl -fsS http://localhost:3000/api/health`.
- Logs: `docker compose logs -f terressamation` or `journalctl -u terressamation -f`.
- Port already in use: change the host side of the port mapping (`"3001:3000"`) or set `PORT`.
- Can't reach Ollama from Docker: `127.0.0.1` inside the container is the container itself. Use `http://host.docker.internal:11434` (Docker Desktop) or the host gateway address, and make Ollama listen on `0.0.0.0`.
- Credentials show "Missing connection" or fail to decrypt: the encryption key changed or `secret.key` was lost. Restore the original key/data, or re-create the credentials.
- Runs time out at the proxy: increase `proxy_read_timeout` and shorten Wait or HTTP timeouts.
- Webhook returns 404: the workflow is not Live, or the path or method does not match.
- Webhook returns 401: header-token auth is enabled and the header name or token does not match.
- Unlock screen says "That access key is not correct": read the key from `TERRESSAMATION_ACCESS_KEY` or `<data folder>/access-key.txt` (in Docker: `docker compose exec terressamation cat /data/access-key.txt`). After 8 wrong tries the same IP waits 5 minutes before it can try again.
- Unlock screen does not appear in development: development runs open unless `TERRESSAMATION_ACCESS_KEY` is set. Production always locks unless `TERRESSAMATION_ALLOW_OPEN=true`.
- Old runs disappear: only the latest 500 executions and 30 versions per workflow are kept.

## Scaling limits

Run one Terressamation process per data directory. There is no queue mode, worker pool, or multi-instance coordination. JSON files are rewritten on change, so two instances sharing a volume can corrupt each other's state. For high-volume or high-availability workloads, wait for the queue and database roadmap items or keep Terressamation for local and small-team automation.
