# Deployment — https://maria.asolutions.uz

Self-managed Ubuntu 24.04 server (`ubuntu@10.0.0.1`), behind Cloudflare.

```
Browser ──HTTPS──> Cloudflare (DNS, edge TLS, proxy)
                     │ HTTPS (Let's Encrypt cert on origin)
                     ▼
                   nginx :443  (only Cloudflare IPs allowed, HTTP→HTTPS redirect, reverse proxy)
                     │ HTTP on loopback
                     ▼
                   Node.js/Express on 127.0.0.1:3091  (systemd service "maria-coffee")
                     │ TCP on loopback
                     ▼
                   PostgreSQL 17 in Docker on 127.0.0.1:5440  (container "maria-coffee-pg", volume "maria-coffee-pgdata")

Multicard ──HTTPS POST──> Cloudflare → nginx → /api/payments/multicard/callback
App ──HTTPS──> dev-mesh.multicard.uz (payments), tasnif.soliq.uz (tax codes), send.api.mailtrap.io (email)
```

| Item | Where |
|---|---|
| Code | `/applications/asolutions/maria` |
| Static UI | `/var/www/maria-coffee` (default; override with `DEPLOY_WEB_DIR`) |
| Secrets | `/applications/asolutions/maria/.env` (mode 600, never in git) |
| Service | `/etc/systemd/system/maria-coffee.service` (runs `node --env-file=.env src/server.js`) |
| nginx site | `/etc/nginx/sites-available/maria.asolutions.uz` (TLS lines added by certbot) |
| Certificate | `/etc/letsencrypt/live/maria.asolutions.uz/` (auto-renewed by certbot timer) |
| Logs | `journalctl -u maria-coffee -f`, `/var/log/nginx/maria_asolutions_*.log` |

## Deploy a new version

```bash
./scripts/deploy.sh
```

It uploads the committed code (`git archive HEAD`), runs `npm ci --omit=dev`, applies `db/setup.js` (idempotent) and restarts the service, then checks `/api/health`.

The deploy script copies `public/` and the Bootstrap CSS file to the nginx web root. In production (`NODE_ENV=production`) Express
does not serve static UI files; nginx serves the web root directly and proxies `/api` to the Node process. In local development
and tests, Express serves `public/` itself.

The nginx site should include the following routing:

```nginx
root /var/www/maria-coffee;

location = / {
    return 302 /menu/;
}

location /api/ {
    proxy_pass http://127.0.0.1:3091;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location / {
    try_files $uri $uri/ =404;
    # Static pages do not pass through Express, so nginx must send the same security headers as helmet.
    # Keep the CSP identical to the one in src/server.js.
    add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; font-src 'self' https: data:; form-action 'self'; frame-ancestors 'self'; img-src 'self' data:; object-src 'none'; script-src 'self' https://static.cloudflareinsights.com; script-src-attr 'none'; style-src 'self'; connect-src 'self' https://cloudflareinsights.com; upgrade-insecure-requests" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "no-referrer" always;
}
```

Check after a deploy: `curl -sI https://maria.asolutions.uz/menu/ | grep -i content-security-policy` must print the policy.

Create `/etc/systemd/system/maria-coffee.service` with:

```ini
[Unit]
Description=Maria Coffee API
After=network.target postgresql.service

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/applications/asolutions/maria
Environment=NODE_ENV=production
Environment=PORT=3091
EnvironmentFile=/applications/asolutions/maria/.env
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
```

Enable and start it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now maria-coffee
sudo systemctl status maria-coffee
```

## Useful commands (on the server)

```bash
sudo systemctl status maria-coffee
sudo journalctl -u maria-coffee -n 100 --no-pager
sudo docker exec -it maria-coffee-pg psql -U maria maria
sudo docker exec maria-coffee-pg pg_dump -U maria maria > maria-$(date +%F).sql   # backup
grep -E 'ADMIN_|STAFF_' /applications/asolutions/maria/.env                         # login accounts
```

## Configuration

| Variable | Production value / meaning |
|---|---|
| `NODE_ENV` | `production` → no dev outbox |
| `PORT` | `3091` (nginx proxies to it; not reachable from outside) |
| `HOST` | not set → the app listens on `127.0.0.1` only. Set `0.0.0.0` only on a platform whose router must reach the app |
| `DATABASE_URL`, `DATABASE_SSL=false` | local container over loopback, so no TLS needed |
| `JWT_SECRET` | 64 random hex chars |
| `PUBLIC_BASE_URL` | `https://maria.asolutions.uz` — used for Multicard return/callback URLs |
| `MULTICARD_*` | Rahmat test stand (sandbox) credentials, store 6 |
| `MULTICARD_CALLBACK_IPS` | `195.158.26.90` — only this IP may call the payment callback (real client IP from nginx/Cloudflare) |
| `MAILTRAP_TOKEN` | **required**: with `NODE_ENV=production` the service refuses to start without it. All email goes through Mailtrap |
| `MAIL_FROM` | sender address on a domain verified in Mailtrap |
| `DEV_FIXED_OTP` | ignored in production (email codes are always random). Delete it from the server's `.env` |

### Switching to real credentials

1. Edit `.env` on the server. `MAILTRAP_TOKEN` (+ `MAIL_FROM` on a verified domain) must be set **before** deploying,
   or the service will not start. Delete `DEV_FIXED_OTP`. For live payments set `MULTICARD_BASE_URL=https://mesh.multicard.uz`, `MULTICARD_APP_ID`, `MULTICARD_SECRET`, `MULTICARD_STORE_ID`.
2. `sudo systemctl restart maria-coffee`

## Security configuration

- **Private files:** Express serves only the `public/` folder; nginx also returns 404 for any dot-file path (`.env`, `.git`) except `/.well-known/`.
- **Network:** app and database listen on `127.0.0.1` only (the app binds to loopback in `src/server.js`, not just behind a firewall); nginx accepts only Cloudflare IP ranges (`snippets/cloudflare-only.conf`), unknown hostnames are dropped (`00-default-deny`).
- **TLS:** Cloudflare at the edge + Let's Encrypt on the origin; HTTP→HTTPS 301; HSTS header from the app.
- **Headers (helmet for `/api`, nginx `add_header` for static pages):** CSP (`script-src 'self'` plus Cloudflare's analytics beacon, `style-src 'self'`), HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy: no-referrer`; `X-Powered-By` removed.
- **Payment callback:** accepted only from Multicard's IP, with a valid md5 signature, and only after Multicard's own API confirms the invoice status and amount.
- **Limits:** nginx `client_max_body_size 64k`, app JSON limit 10 KB, rate limits (auth 30/15 min, API 300/min per real client IP via `trust proxy`).
- **Process:** runs as unprivileged `ubuntu` user with `NoNewPrivileges`, `ProtectSystem=full`, `PrivateTmp`; auto-restart on crash; starts on boot.
- **CORS:** none configured on purpose — the frontend is same-origin, so other sites can't read API responses.
