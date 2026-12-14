# Maria API

Base URL `/api`, same origin as the website. Request and response bodies are JSON.

**Login:** `POST /auth/login` (or `/auth/verify-email`) returns `{ token, user }`. The browser saves the token in
`localStorage` and sends `Authorization: Bearer <token>` on every request. Roles: `customer`, `staff`, `admin`.

**Money:** integers in tiyin (1 so'm = 100 tiyin).

**Errors:** `{ "error": "message" }`; validation errors (400) add `details: [{ field, message }]`.

| Status | Meaning |
|---|---|
| 400 | Validation failed, wrong or expired email code |
| 401 | Not logged in / wrong email or password |
| 403 | Role not allowed, or email not verified (`code: "EMAIL_NOT_VERIFIED"`) |
| 404 | Not found (also: someone else's order) |
| 409 | Duplicate, wrong status order, pickup code already used |
| 415 | Body is not JSON |
| 422 | Tax code not found on tasnif.soliq.uz, product unavailable |
| 429 | Too many requests (login/register: 30 per 15 min per IP) |

## Endpoints

| Method | Path | Who | Body → response |
|---|---|---|---|
| POST | `/auth/register` | anyone | `{ fullName, email, password }` → 201, emails a 6-digit code |
| POST | `/auth/verify-email` | anyone | `{ email, code }` → `{ token, user }` (5 tries, 10 min) |
| POST | `/auth/login` | anyone | `{ email, password }` → `{ token, user }` |
| GET | `/categories` | anyone | `[{ id, name }]` |
| GET | `/products` | anyone | products on the menu; admin `?all=1` also hidden ones |
| POST | `/products` | admin | product body → 201 |
| PUT | `/products/:id` | admin | product body → 200 |
| DELETE | `/products/:id` | admin | 204; 409 if it was already ordered (hide it instead) |
| POST | `/orders` | user | `{ items: [{ productId, quantity }] }` → 201 `{ orderId, total, checkoutUrl }` |
| GET | `/orders` | user | my orders; paid ones include `pickupCode` and `qr` (PNG data URL), unpaid ones `payUrl` (Multicard page, 30 min). Staff: `?scope=today` |
| POST | `/orders/:id/cancel` | owner | only unpaid orders |
| PATCH | `/orders/:id/status` | staff | `{ status: "preparing" \| "ready" }`, only paid → preparing → ready |
| POST | `/pickup/:code/redeem` | staff | completes the order, emails the receipt; second use → 409 |
| POST | `/payments/multicard/callback` | Multicard | see below |
| GET | `/sales` | admin | last 7 days: `{ days: [{ day, orders, revenue }], topProducts: [{ name, sold }] }` |
| GET | `/health` | anyone | `{ status, db }`, 503 if the database is down |

Product body: `{ name, description?, price, categoryId, imageUrl?, isAvailable?, mxik, packageCode }`.
The server checks `mxik` + `packageCode` on tasnif.soliq.uz before saving.

Order prices are read from the database, never from the browser. Order status:
`pending_payment → paid → preparing → ready → completed` (or `pending_payment → cancelled`).

## Example

```http
POST /api/auth/login
Content-Type: application/json

{"email":"ali@example.com","password":"secret123"}

HTTP/1.1 200 OK
{"token":"eyJhbGciOiJIUzI1NiIs...","user":{"id":3,"fullName":"Ali","email":"ali@example.com","role":"customer"}}
```

```http
GET /api/orders
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
```

## Multicard callback

Multicard calls `POST /api/payments/multicard/callback` after the customer pays. The order is marked paid only if:

1. the request comes from Multicard's IP (`MULTICARD_CALLBACK_IPS`, default `195.158.26.90`), otherwise 403;
2. `sign` = `md5(store_id + invoice_id + amount + secret)`;
3. Multicard's own API (`GET /payment/invoice/{uuid}`, called by us) says the payment is `billing`/`success` with the same amount;
4. that amount equals the order total and the order is still unpaid.

Answer: `{ "success": true }`, or `{ "success": false, "message" }` (Multicard then refunds). A repeated callback is
answered `success: true` again without paying twice. When the customer returns to `/orders/`, the server also asks
Multicard for the status of their unpaid orders.
