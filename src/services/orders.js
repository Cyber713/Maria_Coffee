// Order/payment state changes shared by the orders routes and the payment callback.
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { pool } from '../db.js';
import { getInvoice } from './multicard.js';
import { sendMailSafe, orderPaidEmail, receiptEmail } from './mail.js';

// 8 chars from an unambiguous alphabet (32^8 ≈ 1.1 trillion, ~40 bits): short enough to read out loud,
// safe because only logged-in staff can look codes up, codes die at pickup, and the API is rate-limited.
// shortcut: a (practically impossible) collision hits the UNIQUE constraint -> callback 500 -> Multicard retries with a new code.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newPickupCode = () =>
  Array.from(crypto.randomBytes(8), (b) => ALPHABET[b % ALPHABET.length]).join('');

export const qrPng = (code) => QRCode.toBuffer(code, { width: 300, margin: 1 });
export const qrDataUrl = (code) => QRCode.toDataURL(code, { width: 300, margin: 1 });

export async function orderItems(orderId, db = pool) {
  const { rows } = await db.query(
    `SELECT oi.product_id, p.name, oi.quantity, oi.unit_price, p.mxik, p.package_code
     FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY p.name`,
    [orderId],
  );
  return rows;
}

/**
 * Marks a payment succeeded and its order paid — exactly once.
 * Safe to call repeatedly (callback retries + status polling): returns { ok: true } again if already paid.
 * Returns { ok: false, message } when the money must not be accepted (wrong amount, order cancelled).
 */
export async function markPaid(uuid, { amount, receiptUrl, raw }) {
  const client = await pool.connect();
  let paidOrder = null;
  try {
    await client.query('BEGIN');
    // FOR UPDATE locks both rows so a callback and a status poll can't both mark it paid
    const { rows } = await client.query(
      `SELECT p.id AS payment_id, p.status AS payment_status, o.*
       FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE p.multicard_uuid = $1 FOR UPDATE`,
      [uuid],
    );
    const row = rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return { ok: false, message: 'Invoice not found' };
    }
    if (row.payment_status === 'succeeded') {
      await client.query('ROLLBACK');
      return { ok: true, already: true };
    }
    if (Number(amount) !== row.total) {
      await client.query(`UPDATE payments SET status='failed', raw_payload=$2, updated_at=now() WHERE id=$1`, [row.payment_id, raw]);
      await client.query('COMMIT');
      return { ok: false, message: 'Amount does not match the order' };
    }
    if (row.status !== 'pending_payment') {
      await client.query('ROLLBACK');
      return { ok: false, message: 'Order is no longer awaiting payment' };
    }
    await client.query(
      `UPDATE payments SET status='succeeded', receipt_url=$2, raw_payload=$3, updated_at=now() WHERE id=$1`,
      [row.payment_id, receiptUrl, raw],
    );
    let upd;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await client.query('SAVEPOINT pickup_code');
        upd = await client.query(`UPDATE orders SET status='paid', pickup_code=$2 WHERE id=$1 RETURNING *`, [
          row.id,
          newPickupCode(),
        ]);
        await client.query('RELEASE SAVEPOINT pickup_code');
        break;
      } catch (err) {
        if (err.code !== '23505') throw err;
        await client.query('ROLLBACK TO SAVEPOINT pickup_code');
        await client.query('RELEASE SAVEPOINT pickup_code');
        if (attempt === 4) throw err;
      }
    }
    await client.query('COMMIT');
    paidOrder = upd.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // After commit: email the QR (failure here must not undo the payment)
  const [items, user] = await Promise.all([
    orderItems(paidOrder.id),
    pool.query(`SELECT email FROM users WHERE id = $1`, [paidOrder.user_id]).then((r) => r.rows[0]),
  ]);
  sendMailSafe({ to: user.email, ...orderPaidEmail(paidOrder, items, await qrPng(paidOrder.pickup_code)) });
  return { ok: true };
}

/**
 * Asks Multicard for the latest invoice status of a pending order and applies it.
 * Returns the payment page URL when the invoice is still waiting to be paid.
 */
export async function syncPayment(orderId) {
  const { rows } = await pool.query(
    `SELECT multicard_uuid FROM payments WHERE order_id = $1 AND status = 'created' AND multicard_uuid IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [orderId],
  );
  if (!rows[0]) return;
  const inv = await getInvoice(rows[0].multicard_uuid);
  if (inv.status === 'success') {
    await markPaid(rows[0].multicard_uuid, { amount: inv.amount, receiptUrl: inv.receiptUrl, raw: inv.raw });
  } else if (inv.status === 'error' || inv.status === 'revert') {
    await pool.query(`UPDATE payments SET status='failed', raw_payload=$2, updated_at=now() WHERE multicard_uuid=$1`, [
      rows[0].multicard_uuid,
      inv.raw,
    ]);
  } else if (inv.status === 'draft') {
    return inv.checkoutUrl;
  }
}

export async function sendReceipt(order) {
  const [items, user, pay] = await Promise.all([
    orderItems(order.id),
    pool.query(`SELECT email FROM users WHERE id = $1`, [order.user_id]).then((r) => r.rows[0]),
    pool
      .query(`SELECT receipt_url FROM payments WHERE order_id = $1 AND status = 'succeeded' LIMIT 1`, [order.id])
      .then((r) => r.rows[0]),
  ]);
  sendMailSafe({ to: user.email, ...receiptEmail(order, items, pay?.receipt_url) });
}
