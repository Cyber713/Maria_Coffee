// API tests: functional, validation and security. Run with: npm test
// Uses the maria_test database (.env.test) and a fake Multicard + tasnif server on port 4599.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { pool } from '../src/db.js';
import { setup } from '../db/setup.js';
import { app } from '../src/server.js';
import { outbox } from '../src/services/mail.js';

let fake;
const invoices = new Map(); // fake Multicard state: uuid -> { amount, status }

before(async () => {
  const f = express();
  f.use(express.json());
  f.post('/auth', (req, res) => res.json({ token: 't', expiry: '2099-01-01 00:00:00' }));
  f.post('/payment/invoice', (req, res) => {
    const uuid = crypto.randomUUID();
    invoices.set(uuid, { amount: req.body.amount, status: 'draft' });
    res.json({ success: true, data: { uuid, checkout_url: 'https://checkout.example/pay' } });
  });
  f.get('/payment/invoice/:uuid', (req, res) => {
    const inv = invoices.get(req.params.uuid);
    res.json({ success: true, data: { checkout_url: 'https://checkout.example/pay', payment: { status: inv.status, payment_amount: inv.amount } } });
  });
  f.get('/tasnif/mxik/get/by-mxik', (req, res) =>
    req.query.mxikCode === '01905007001000000'
      ? res.json({ mxikCode: req.query.mxikCode, mxikName: 'Пирожные', packages: [{ code: 1437358, name: 'шт.' }] })
      : res.status(403).send("MXIK ma'lumotlari topilmadi"),
  );
  fake = f.listen(4599);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await setup({ quiet: true });
});

after(async () => {
  fake.close();
  await pool.end();
});

// helpers
const post = (url, body, token) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body);
const get = (url, token) => request(app).get(url).set('Authorization', `Bearer ${token}`);
const sign = (b) => crypto.createHash('md5').update(`${b.store_id}${b.invoice_id}${b.amount}${process.env.MULTICARD_SECRET}`).digest('hex');
const uuidOf = async (orderId) => (await pool.query(`SELECT multicard_uuid FROM payments WHERE order_id = $1`, [orderId])).rows[0].multicard_uuid;
const callback = (body) => request(app).post('/api/payments/multicard/callback').send({ ...body, sign: sign(body) });

async function customer() {
  const email = `c${crypto.randomUUID().slice(0, 8)}@test.uz`;
  await post('/api/auth/register', { fullName: 'Test User', email, password: 'password123' }).expect(201);
  return (await post('/api/auth/verify-email', { email, code: '111111' }).expect(200)).body.token;
}
async function login(role) {
  const body = { email: process.env[`${role}_EMAIL`], password: process.env[`${role}_PASSWORD`] };
  return (await post('/api/auth/login', body).expect(200)).body.token;
}
async function paidOrder(token) {
  const { orderId, total } = (await post('/api/orders', { items: [{ productId: 1, quantity: 2 }] }, token).expect(201)).body;
  const uuid = await uuidOf(orderId);
  invoices.get(uuid).status = 'billing';
  await callback({ store_id: 6, amount: total, invoice_id: 'x', uuid }).expect(200, { success: true });
  return orderId;
}

// ---------- auth ----------
test('register -> login blocked until verified -> verify code -> token', async () => {
  const email = 'flow@test.uz';
  await post('/api/auth/register', { fullName: 'Flow', email, password: 'password123' }).expect(201);
  assert.match(outbox[0].subject, /code/);
  assert.equal((await post('/api/auth/login', { email, password: 'password123' }).expect(403)).body.code, 'EMAIL_NOT_VERIFIED');
  await post('/api/auth/verify-email', { email, code: '000000' }).expect(400);
  const res = await post('/api/auth/verify-email', { email, code: '111111' }).expect(200);
  assert.ok(res.body.token);
  assert.equal(res.headers['set-cookie'], undefined); // no cookies: token goes to localStorage
  await post('/api/auth/login', { email, password: 'password123' }).expect(200);
});

test('password is stored as a bcrypt hash', async () => {
  await customer();
  const { rows } = await pool.query(`SELECT password_hash FROM users ORDER BY id DESC LIMIT 1`);
  assert.match(rows[0].password_hash, /^\$2[aby]\$12\$/);
});

test('email code locks after 5 wrong attempts', async () => {
  const email = 'brute@test.uz';
  await post('/api/auth/register', { fullName: 'Brute', email, password: 'password123' }).expect(201);
  for (let i = 0; i < 5; i++) await post('/api/auth/verify-email', { email, code: '999999' }).expect(400);
  await post('/api/auth/verify-email', { email, code: '111111' }).expect(400);
});

test('validation errors, duplicate email, same message for wrong password and unknown email', async () => {
  const bad = await post('/api/auth/register', { fullName: 'X', email: 'nope', password: 'short' }).expect(400);
  assert.deepEqual(bad.body.details.map((d) => d.field).sort(), ['email', 'fullName', 'password']);
  await post('/api/auth/register', { fullName: 'Dup', email: 'FLOW@test.uz', password: 'password123' }).expect(409);
  const a = await post('/api/auth/login', { email: 'flow@test.uz', password: 'wrong-pass' }).expect(401);
  const b = await post('/api/auth/login', { email: 'ghost@test.uz', password: 'wrong-pass' }).expect(401);
  assert.equal(a.body.error, b.body.error);
});

test('forged or edited JWT is rejected', async () => {
  const token = await customer();
  const [h, p, s] = token.split('.');
  const asAdmin = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), role: 'admin' })).toString('base64url');
  await post('/api/products', {}, `${h}.${asAdmin}.${s}`).expect(401);
  const none = Buffer.from('{"alg":"none"}').toString('base64url');
  await post('/api/products', {}, `${none}.${asAdmin}.`).expect(401);
});

test('non-JSON bodies are rejected', async () => {
  await request(app).post('/api/auth/login').type('form').send('email=a').expect(415);
});

test('SQL injection payloads are treated as data', async () => {
  const users = async () => (await pool.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n;
  const before = await users();
  // login bypass attempts: in the password (reaches the query as a parameter) and in the email (fails validation)
  await post('/api/auth/login', { email: process.env.ADMIN_EMAIL, password: `' OR '1'='1' --` }).expect(401);
  await post('/api/auth/login', { email: `${process.env.ADMIN_EMAIL}' OR '1'='1`, password: 'x' }).expect(400);
  // stacked query in a text field: stored as plain text, nothing is dropped
  const name = `Robert'); DROP TABLE users;--`;
  await post('/api/auth/register', { fullName: name, email: 'bobby@test.uz', password: 'password123' }).expect(201);
  const { rows } = await pool.query(`SELECT full_name FROM users WHERE email = 'bobby@test.uz'`);
  assert.equal(rows[0].full_name, name);
  assert.equal(await users(), before + 1);
  // ids, JSON fields and query strings
  const token = await customer();
  await post('/api/orders/1%20OR%201=1/cancel', {}, token).expect(400);
  await post('/api/orders', { items: [{ productId: '1; DROP TABLE orders', quantity: 1 }] }, token).expect(400);
  const menu = (await request(app).get('/api/products').expect(200)).body.length;
  assert.equal((await request(app).get(`/api/products?all=1'%20OR%20'1'='1`).expect(200)).body.length, menu);
});

test('fixed test code is ignored in production', async () => {
  const email = 'prod@test.uz';
  const log = console.log;
  process.env.NODE_ENV = 'production';
  console.log = () => {}; // outside test mode the dev mailer prints every email
  try {
    await post('/api/auth/register', { fullName: 'Prod', email, password: 'password123' }).expect(201);
    const sent = outbox[0].subject.match(/\d{6}/)[0]; // a random code, even though DEV_FIXED_OTP=111111 is set
    if (sent !== '111111') await post('/api/auth/verify-email', { email, code: '111111' }).expect(400); // 1 in a million
    await post('/api/auth/verify-email', { email, code: sent }).expect(200);
  } finally {
    process.env.NODE_ENV = 'test';
    console.log = log;
  }
});

// ---------- products (CRUD) ----------
test('public menu hides unavailable products; only admin can change products', async () => {
  assert.equal((await request(app).get('/api/products').expect(200)).body.length, 12);
  const body = { name: 'Bun', price: 1000000, categoryId: 2, mxik: '01905007001000000', packageCode: '1437358' };
  await post('/api/products', body).expect(401);
  await post('/api/products', body, await customer()).expect(403);
  await post('/api/products', body, await login('STAFF')).expect(403);
});

test('admin product CRUD with tax-code check', async () => {
  const admin = await login('ADMIN');
  const base = { name: 'Test Bun', price: 1000000, categoryId: 2, mxik: '01905007001000000' };
  await post('/api/products', { ...base, packageCode: '999' }, admin).expect(422); // package not of this MXIK
  await post('/api/products', { ...base, mxik: '99999999999999999', packageCode: '1437358' }, admin).expect(422);
  await post('/api/products', { ...base, mxik: '123', packageCode: '1437358' }, admin).expect(400);
  const created = await post('/api/products', { ...base, packageCode: '1437358' }, admin).expect(201);
  assert.equal(created.body.mxikName, 'Пирожные');
  const id = created.body.id;
  await request(app).put(`/api/products/${id}`).set('Authorization', `Bearer ${admin}`)
    .send({ ...base, packageCode: '1437358', isAvailable: false }).expect(200);
  assert.ok(!(await request(app).get('/api/products')).body.some((p) => p.id === id)); // hidden from customers
  assert.ok((await get('/api/products?all=1', admin)).body.some((p) => p.id === id)); // admin still sees it
  await post('/api/products', { ...base, packageCode: '1437358' }, admin).expect(409); // duplicate name
  await request(app).delete(`/api/products/${id}`).set('Authorization', `Bearer ${admin}`).expect(204);
});

// ---------- orders & payment ----------
test('order total comes from database prices, not the client', async () => {
  const token = await customer();
  const res = await post('/api/orders', { items: [{ productId: 1, quantity: 2, price: 1 }] }, token).expect(201);
  const { rows } = await pool.query(`SELECT price FROM products WHERE id = 1`);
  assert.equal(res.body.total, rows[0].price * 2);
  assert.equal(res.body.checkoutUrl, 'https://checkout.example/pay');
  await post('/api/orders', { items: [] }, token).expect(400);
  await post('/api/orders', { items: [{ productId: 9999, quantity: 1 }] }, token).expect(422);
  await post('/api/orders', { items: [{ productId: 1, quantity: 1 }] }).expect(401);
});

test('duplicate cart lines are combined server-side', async () => {
  const token = await customer();
  const res = await post('/api/orders', {
    items: [{ productId: 1, quantity: 2 }, { productId: 1, quantity: 3 }],
  }, token).expect(201);
  const { rows } = await pool.query(`SELECT oi.quantity FROM order_items oi WHERE oi.order_id = $1`, [res.body.orderId]);
  assert.deepEqual(rows.map((r) => r.quantity), [5]);
  await post('/api/orders', { items: [{ productId: 1, quantity: 15 }, { productId: 1, quantity: 6 }] }, token).expect(400);
});

test('customers only see and cancel their own orders (IDOR)', async () => {
  const a = await customer();
  const b = await customer();
  const { orderId } = (await post('/api/orders', { items: [{ productId: 1, quantity: 1 }] }, a).expect(201)).body;
  assert.equal((await get('/api/orders', b)).body.length, 0);
  assert.equal((await get('/api/orders?scope=today', b)).body.length, 0); // customers can't use the staff view
  await post(`/api/orders/${orderId}/cancel`, {}, b).expect(404);
  await post(`/api/orders/${orderId}/cancel`, {}, a).expect(200);
});

test('payment callback: Multicard IP + signature + confirmation from Multicard API, idempotent', async () => {
  const token = await customer();
  const { orderId, total } = (await post('/api/orders', { items: [{ productId: 2, quantity: 1 }] }, token).expect(201)).body;
  const uuid = await uuidOf(orderId);
  const body = { store_id: 6, amount: total, invoice_id: 'x', uuid };

  await callback(body).set('X-Forwarded-For', '203.0.113.9').expect(403); // not Multicard's IP
  assert.equal((await callback(body)).body.success, false); // API still says "draft"
  invoices.get(uuid).status = 'billing';
  assert.equal((await request(app).post('/api/payments/multicard/callback').send({ ...body, sign: 'forged' })).body.success, false);
  assert.equal((await callback({ ...body, amount: 1 })).body.success, false); // amount differs from Multicard's
  const emails = outbox.length;
  assert.equal((await callback(body)).body.success, true);
  assert.equal((await callback(body)).body.success, true); // retry: no double processing
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(outbox.length, emails + 1, 'one confirmation email');
  const [order] = (await get('/api/orders', token)).body;
  assert.equal(order.status, 'paid');
  assert.match(order.pickupCode, /^[A-Z2-9]{8}$/);
  assert.match(order.qr, /^data:image\/png;base64,/);
  await post(`/api/orders/${orderId}/cancel`, {}, token).expect(404); // paid orders can't be cancelled
});

test('returning customer: order list asks Multicard and marks the order paid', async () => {
  const token = await customer();
  const { orderId } = (await post('/api/orders', { items: [{ productId: 4, quantity: 1 }] }, token).expect(201)).body;
  const [unpaid] = (await get('/api/orders', token)).body;
  assert.equal(unpaid.status, 'pending_payment');
  assert.equal(unpaid.payUrl, 'https://checkout.example/pay'); // "Pay now" link for an unpaid order
  invoices.get(await uuidOf(orderId)).status = 'success';
  assert.equal((await get('/api/orders', token)).body[0].status, 'paid');
});

test('staff: status order enforced, pickup code single-use, receipt emailed', async () => {
  const token = await customer();
  const id = await paidOrder(token);
  const { pickup_code: code } = (await pool.query(`SELECT pickup_code FROM orders WHERE id = $1`, [id])).rows[0];
  const staff = await login('STAFF');
  const patch = (status) => request(app).patch(`/api/orders/${id}/status`).set('Authorization', `Bearer ${staff}`).send({ status });

  await post(`/api/pickup/${code}/redeem`, {}, token).expect(403); // customers can't redeem
  await patch('ready').expect(409); // can't skip "preparing"
  await patch('preparing').expect(200);
  await patch('ready').expect(200);
  assert.ok((await get('/api/orders?scope=today', staff)).body.some((o) => o.id === id && !o.qr)); // staff don't get the QR
  await post(`/api/pickup/${code}/redeem`, {}, staff).expect(200);
  await post(`/api/pickup/${code}/redeem`, {}, staff).expect(409); // single use
  await new Promise((r) => setTimeout(r, 100));
  assert.match(outbox[0].subject, /Receipt/);
});

test('security headers, health check, private files not served', async () => {
  const res = await request(app).get('/api/health').expect(200, { status: 'ok', db: 'ok' });
  assert.match(res.headers['content-security-policy'], /script-src 'self'/);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.equal(res.headers['access-control-allow-origin'], undefined); // no CORS
  for (const path of ['/.env', '/server.js', '/package.json', '/db/schema.sql']) await request(app).get(path).expect(404);
  await request(app).get('/menu/').expect(200);
});

test('sales report: admin only, counts paid orders', async () => {
  await get('/api/sales', await login('STAFF')).expect(403);
  await get('/api/sales', await customer()).expect(403);
  const { days, topProducts } = (await get('/api/sales', await login('ADMIN')).expect(200)).body;
  assert.ok(days[0].orders > 0 && days[0].revenue > 0); // earlier tests paid for orders today
  assert.ok(topProducts.length > 0);
});
