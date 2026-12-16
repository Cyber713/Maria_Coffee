# Maria Coffee & Bakery

Order coffee and pastries ahead, pay online with Multicard, pick up with a QR code.

In local development Node serves the UI from `public/`. In production nginx serves that static UI and proxies `/api`
to Node.

**Live:** https://maria.asolutions.uz

Node.js + Express 5 · PostgreSQL 17 · HTML + Bootstrap 5 + plain JavaScript (no build step).

| Document | What's in it |
|---|---|
| [docs/USER-GUIDE.md](docs/USER-GUIDE.md) | How customers, staff and the admin use the site |
| [docs/API.md](docs/API.md) | Every endpoint, status codes, the payment callback |
| [docs/ER-DIAGRAM.md](docs/ER-DIAGRAM.md) | Database tables, relationships, normalisation |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Server setup, configuration, security, deploying |

## Features

- **Customers:** create an account (6-digit code by email), browse the menu by category, cart, pay on the Multicard
  page, follow the order (Paid → Preparing → Ready) and show the pickup QR code. Unpaid orders can be paid later or cancelled.
- **Staff** (`/staff/`): today's orders in three columns, move them forward, hand over by pickup code; the customer gets an email receipt.
- **Admin** (`/admin/`): sales of the last 7 days; products table with add / edit / delete. Tax codes (MXIK, package code)
  are checked on tasnif.soliq.uz before a product is saved.
- **Security:** bcrypt passwords, JWT (Bearer token), roles and ownership checks, zod validation, parameterised SQL,
  helmet headers with a strict CSP, rate limits. The payment callback is accepted only from Multicard's IP, with a valid
  signature, and after Multicard's own API confirms the payment.

## Run locally

Requirements: Node.js 22.9+, Podman or Docker.

```bash
podman run -d --name maria-pg -e POSTGRES_USER=maria -e POSTGRES_PASSWORD=maria_dev_pw -e POSTGRES_DB=maria \
  -p 127.0.0.1:5434:5432 -v maria-pgdata:/var/lib/postgresql/data docker.io/library/postgres:17-alpine
cp .env.example .env      # then fill JWT_SECRET, MULTICARD_SECRET, ADMIN_PASSWORD, STAFF_PASSWORD
npm install
npm run db:setup          # tables + menu + admin/staff accounts (safe to re-run)
npm run dev               # http://localhost:3000
```

Without `MAILTRAP_TOKEN`, emails are printed to the console. With `DEV_FIXED_OTP=111111` every email code is `111111`.
In production (`NODE_ENV=production`) `MAILTRAP_TOKEN` is required and `DEV_FIXED_OTP` is ignored. The server listens on
`127.0.0.1` unless `HOST` is set.

Payments: Multicard can't call back to `localhost`, so a local payment is never confirmed. Test the full payment on
the deployed site.

## Tests

```bash
podman exec maria-pg createdb -U maria maria_test   # once
npm test
```

18 API tests (node:test + supertest) on a separate database with fake Multicard and tasnif servers. They cover the
main flows, validation and security: SQL injection, other customers' orders, forged tokens, forged or unconfirmed
payment callbacks, code guessing, price tampering, single-use pickup codes.

## Structure

```
src/                 the server
  server.js          app setup: security headers, static files, routes, error handler
  db.js              PostgreSQL connection pool
  middleware.js      Bearer JWT, roles, validation, rate limits
  routes/            auth.js · catalog.js (categories, products) · orders.js (orders, staff, sales, payment callback)
  services/          multicard.js · tasnif.js · mail.js (Mailtrap) · orders.js (mark paid, QR, receipt)
public/              the website: one folder per page, each with its own html, css and js
  menu/ cart/ login/ register/ orders/ staff/ admin/ admin/products/
  shared/            api.js (API helper, top menu, cart) and style.css (design rules)
  img/               product pictures (SVG)
db/                  schema.sql · seed.sql · setup.js
test/                API tests
docs/                documentation and the ER diagram
scripts/deploy.sh    deploys the last commit to the server
```
