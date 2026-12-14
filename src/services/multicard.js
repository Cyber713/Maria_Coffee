// Multicard payment gateway (Rahmat test stand in development). Docs: https://docs.multicard.uz
import crypto from 'node:crypto';
import { HttpError } from '../middleware.js';

const cfg = () => ({
  base: (process.env.MULTICARD_BASE_URL || 'https://dev-mesh.multicard.uz').replace(/\/$/, ''),
  appId: process.env.MULTICARD_APP_ID,
  secret: process.env.MULTICARD_SECRET,
  storeId: Number(process.env.MULTICARD_STORE_ID),
});

let cachedToken = null; // { token, expiresAt } — token lives 24 h; docs ask us to reuse it

async function getToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const { base, appId, secret } = cfg();
  const res = await fetch(`${base}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ application_id: appId, secret }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new HttpError(502, 'Payment provider login failed');
  const d = await res.json();
  // expiry is "YYYY-MM-DD HH:mm:ss" in GMT+5
  const expiresAt = Date.parse(`${d.expiry.replace(' ', 'T')}+05:00`) || Date.now() + 23 * 3600_000;
  cachedToken = { token: d.token, expiresAt };
  return d.token;
}

async function api(method, path, body) {
  const doCall = async () =>
    fetch(`${cfg().base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  let res;
  try {
    res = await doCall();
    if (res.status === 401) {
      cachedToken = null; // token expired early: get a new one once
      res = await doCall();
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'Payment provider is not responding, try again');
  }
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.success === false) {
    console.error('Multicard error', res.status, JSON.stringify(d));
    throw new HttpError(502, 'Payment provider rejected the request');
  }
  return d.data;
}

/** Creates a hosted-checkout invoice. items: [{ name, quantity, unit_price, mxik, package_code }] */
export async function createInvoice({ invoiceId, amount, items, returnUrl, callbackUrl }) {
  const data = await api('POST', '/payment/invoice', {
    store_id: cfg().storeId,
    amount,
    invoice_id: invoiceId,
    lang: 'en',
    return_url: returnUrl,
    return_error_url: returnUrl,
    callback_url: callbackUrl,
    ttl: 30 * 60, // unpaid invoice expires after 30 minutes
    ofd: items.map((i) => ({
      qty: i.quantity,
      price: i.unit_price,
      total: i.unit_price * i.quantity,
      mxik: i.mxik.trim(),
      package_code: i.package_code,
      name: i.name,
      vat: 0,
    })),
  });
  return { uuid: data.uuid, checkoutUrl: data.checkout_url };
}

/** Status lookup, used when the customer returns (callbacks can't reach a laptop in development). */
export async function getInvoice(uuid) {
  const d = await api('GET', `/payment/invoice/${encodeURIComponent(uuid)}`);
  return {
    status: d.payment?.status, // draft | progress | billing | success | error | revert
    amount: d.payment?.payment_amount ?? d.amount,
    receiptUrl: d.payment?.receipt_url || null,
    checkoutUrl: d.checkout_url,
    raw: d,
  };
}

// Callbacks are accepted only from these addresses (docs: Multicard sends from 195.158.26.90)
export const callbackIps = () =>
  (process.env.MULTICARD_CALLBACK_IPS || '195.158.26.90').split(',').map((s) => s.trim()).filter(Boolean);

/** Callback signature: md5("{store_id}{invoice_id}{amount}{secret}"), compared in constant time. */
export function verifyCallbackSign(body) {
  const expected = crypto
    .createHash('md5')
    .update(`${body.store_id}${body.invoice_id}${body.amount}${cfg().secret}`)
    .digest('hex');
  const given = String(body.sign || '').toLowerCase();
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
