// Orders, staff workflow and the Multicard payment callback.
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { HttpError, validate, requireAuth, requireRole } from '../middleware.js';
import { createInvoice, getInvoice, verifyCallbackSign, callbackIps } from '../services/multicard.js';
import { markPaid, syncPayment, orderItems, qrDataUrl, sendReceipt, newPickupCode } from '../services/orders.js';

const router = Router();
const staff = requireRole('staff', 'admin');
const idParam = validate(z.object({ id: z.coerce.number().int().positive() }), 'params');
const base = (req) => process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`;

// ---------- customer ----------
const orderBody = z.object({
  items: z.array(z.object({ productId: z.number().int().positive(), quantity: z.number().int().min(1).max(20) })).min(1, 'Cart is empty').max(30),
});

router.post('/orders', requireAuth, validate(orderBody), async (req, res) => {
  const quantities = new Map();
  for (const item of req.body.items) {
    const quantity = (quantities.get(item.productId) || 0) + item.quantity;
    if (quantity > 20) throw new HttpError(400, 'No more than 20 of each product can be ordered');
    quantities.set(item.productId, quantity);
  }
  const items = [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
  const client = await pool.connect();
  let order;
  try {
    await client.query('BEGIN'); // order + its items are saved together or not at all
    // Prices come from the database, never from the browser
    const { rows: products } = await client.query(`SELECT id, price FROM products WHERE id = ANY($1::int[]) AND is_available`, [
      items.map((i) => i.productId),
    ]);
    if (products.length !== items.length) throw new HttpError(422, 'Some items are no longer available');
    const price = Object.fromEntries(products.map((p) => [p.id, p.price]));
    const total = items.reduce((sum, i) => sum + price[i.productId] * i.quantity, 0);
    if (!Number.isSafeInteger(total) || total > 2_147_483_647) {
      throw new HttpError(422, 'The order total is too large');
    }
    order = (await client.query(`INSERT INTO orders (user_id, total) VALUES ($1, $2) RETURNING *`, [req.user.id, total])).rows[0];
    for (const i of items) {
      await client.query(`INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES ($1, $2, $3, $4)`, [
        order.id, i.productId, i.quantity, price[i.productId],
      ]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const invoice = await createInvoice({
    invoiceId: 'MARIA-' + newPickupCode(), // random, so it stays unique even if the database is reset (shared sandbox store)
    amount: order.total,
    items: await orderItems(order.id),
    returnUrl: `${base(req)}/orders/`,
    callbackUrl: `${base(req)}/api/payments/multicard/callback`,
  });
  await pool.query(`INSERT INTO payments (order_id, multicard_uuid, amount) VALUES ($1, $2, $3)`, [order.id, invoice.uuid, order.total]);
  res.status(201).json({ orderId: order.id, total: order.total, checkoutUrl: invoice.checkoutUrl });
});

// Customers: their own orders. Staff with ?scope=today: today's orders of everyone.
router.get('/orders', requireAuth, async (req, res) => {
  const today = req.query.scope === 'today' && ['staff', 'admin'].includes(req.user.role);

  // The customer may have just come back from Multicard: ask it about their unpaid orders.
  // Only while the invoice lives (30 min). Still unpaid -> we get the payment page URL for a "Pay now" link.
  const payUrl = {};
  if (!today) {
    const { rows } = await pool.query(
      `SELECT id FROM orders WHERE user_id = $1 AND status = 'pending_payment' AND created_at > now() - interval '30 minutes'`,
      [req.user.id],
    );
    for (const o of rows) payUrl[o.id] = await syncPayment(o.id).catch((err) => console.error('Payment sync failed:', err.message));
  }

  // One query: each order with its items as a JSON array
  const { rows } = await pool.query(
    `SELECT o.id, o.status, o.total, o.created_at, o.pickup_code, u.full_name,
       (SELECT json_agg(json_build_object('name', p.name, 'quantity', oi.quantity, 'unitPrice', oi.unit_price) ORDER BY p.name)
        FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
     FROM orders o JOIN users u ON u.id = o.user_id
     WHERE ${today ? `o.created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent'` : 'o.user_id = $1'}
     ORDER BY o.id DESC LIMIT 100`,
    today ? [] : [req.user.id],
  );
  const out = [];
  for (const o of rows) {
    const active = ['paid', 'preparing', 'ready'].includes(o.status);
    out.push({
      id: o.id,
      status: o.status,
      total: o.total,
      createdAt: o.created_at,
      customerName: o.full_name,
      items: o.items,
      ...(o.status === 'pending_payment' && payUrl[o.id] && { payUrl: payUrl[o.id] }),
      // the pickup QR is only shown to the customer who owns the order
      ...(active && !today && { pickupCode: o.pickup_code, qr: await qrDataUrl(o.pickup_code) }),
    });
  }
  res.json(out);
});

router.post('/orders/:id/cancel', requireAuth, idParam, async (req, res) => {
  // user_id in the WHERE: customers can only cancel their own unpaid orders
  const { rows } = await pool.query(
    `UPDATE orders SET status = 'cancelled' WHERE id = $1 AND user_id = $2 AND status = 'pending_payment' RETURNING id, status`,
    [req.params.id, req.user.id],
  );
  if (!rows[0]) throw new HttpError(404, 'No unpaid order with this id');
  res.json(rows[0]);
});

// ---------- staff ----------
router.patch('/orders/:id/status', staff, idParam, validate(z.object({ status: z.enum(['preparing', 'ready']) })), async (req, res) => {
  const from = req.body.status === 'preparing' ? 'paid' : 'preparing'; // only paid -> preparing -> ready
  const { rows } = await pool.query(`UPDATE orders SET status = $1 WHERE id = $2 AND status = $3 RETURNING id, status`, [
    req.body.status, req.params.id, from,
  ]);
  if (!rows[0]) throw new HttpError(409, `Order must be "${from}" first`);
  res.json(rows[0]);
});

router.post('/pickup/:code/redeem', staff, validate(z.object({ code: z.string().toUpperCase().regex(/^[A-Z0-9]{8}$/) }), 'params'), async (req, res) => {
  // Single use: works only while the order is waiting for pickup
  const { rows } = await pool.query(
    `UPDATE orders SET status = 'completed', picked_up_at = now()
     WHERE pickup_code = $1 AND status IN ('paid', 'preparing', 'ready') RETURNING *`,
    [req.params.code],
  );
  if (!rows[0]) throw new HttpError(409, 'Unknown code or order already picked up');
  await sendReceipt(rows[0]);
  res.json({ id: rows[0].id, status: 'completed' });
});

// ---------- admin: sales ----------
const PAID = `o.status IN ('paid', 'preparing', 'ready', 'completed')`;
const DAY = `(o.created_at AT TIME ZONE 'Asia/Tashkent')::date`; // count days in Tashkent time

// Revenue and paid orders per day for the last 7 days, plus the best-selling products
router.get('/sales', requireRole('admin'), async (req, res) => {
  const days = await pool.query(
    `SELECT to_char(${DAY}, 'YYYY-MM-DD') AS day, SUM(o.total)::int AS revenue, COUNT(*)::int AS orders
     FROM orders o WHERE ${PAID} AND o.created_at > now() - interval '7 days'
     GROUP BY ${DAY} ORDER BY ${DAY} DESC`,
  );
  const top = await pool.query(
    `SELECT p.name, SUM(oi.quantity)::int AS sold FROM order_items oi
     JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
     WHERE ${PAID} AND o.created_at > now() - interval '7 days'
     GROUP BY p.name ORDER BY sold DESC LIMIT 5`,
  );
  res.json({ days: days.rows, topProducts: top.rows });
});

// ---------- Multicard callback (server-to-server) ----------
// Money is accepted only if: 1) the request comes from Multicard's IP, 2) the md5 signature is right,
// 3) Multicard's own API (asked by us) confirms the invoice is being paid with the same amount.
// Multicard cancels the payment unless we answer HTTP 200 with success:true.
router.post('/payments/multicard/callback', async (req, res) => {
  const ip = req.ip?.replace(/^::ffff:/, '');
  if (!callbackIps().includes(ip)) return res.status(403).json({ success: false, message: 'Forbidden' });

  const b = req.body || {};
  if (!verifyCallbackSign(b) || Number(b.store_id) !== Number(process.env.MULTICARD_STORE_ID)) {
    return res.json({ success: false, message: 'Invalid signature' });
  }
  let inv;
  try {
    inv = await getInvoice(String(b.uuid));
  } catch {
    return res.status(500).json({ success: false, message: 'Could not verify payment, retry' }); // Multicard retries later
  }
  // 'billing' = Multicard is waiting for this very callback
  if (!['billing', 'success'].includes(inv.status) || Number(inv.amount) !== Number(b.amount)) {
    return res.json({ success: false, message: 'Payment not confirmed' });
  }
  const result = await markPaid(String(b.uuid), { amount: inv.amount, receiptUrl: inv.receiptUrl || b.receipt_url || null, raw: b });
  res.json(result.ok ? { success: true } : { success: false, message: result.message });
});

export default router;
