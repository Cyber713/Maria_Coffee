// Transactional email via Mailtrap's Email Sending API.
// Production always sends through Mailtrap (server.js refuses to start without MAILTRAP_TOKEN).
// Without MAILTRAP_TOKEN (local dev / tests) emails are printed to the console
// and kept in memory (the tests read them).
const SEND_URL = process.env.MAILTRAP_SANDBOX_INBOX_ID
  ? `https://sandbox.api.mailtrap.io/api/send/${process.env.MAILTRAP_SANDBOX_INBOX_ID}`
  : 'https://send.api.mailtrap.io/api/send';

export const outbox = []; // dev/tests: emails that would have been sent

/** attachments: [{ filename, content (Buffer), type, content_id }] — content_id makes it inline (cid:) */
export async function sendMail({ to, subject, text, html, attachments = [] }) {
  if (!process.env.MAILTRAP_TOKEN) {
    outbox.unshift({ to, subject, text, html, attachments: attachments.map((a) => a.filename), at: new Date() });
    outbox.length = Math.min(outbox.length, 50);
    if (process.env.NODE_ENV !== 'test') console.log(`\n[mail:dev] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return;
  }
  const res = await fetch(SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.MAILTRAP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { email: process.env.MAIL_FROM || 'no-reply@maria.uz', name: 'Maria Coffee & Bakery' },
      to: [{ email: to }],
      subject,
      text,
      html,
      attachments: attachments.map((a) => ({
        filename: a.filename,
        content: a.content.toString('base64'),
        type: a.type,
        disposition: a.content_id ? 'inline' : 'attachment',
        content_id: a.content_id,
      })),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Mailtrap ${res.status}: ${await res.text()}`);
}

// Email must never break the main action (payment, pickup): log and carry on.
export function sendMailSafe(msg) {
  sendMail(msg).catch((err) => console.error('Email failed:', err.message));
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const som = (tiyin) => `${(tiyin / 100).toLocaleString('en-US').replace(/,/g, ' ')} so'm`;

const layout = (body) => `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#2b2b2b">
<h1 style="font-family:Georgia,serif;color:#5b3a29">Maria</h1>${body}
<p style="color:#888;font-size:12px">Maria Coffee &amp; Bakery</p></div>`;

export function otpEmail(code) {
  const what = 'verify your email';
  return {
    subject: `Your Maria code: ${code}`,
    text: `Use this code to ${what}: ${code}\nIt expires in 10 minutes. If you didn't request it, ignore this email.`,
    html: layout(`<p>Use this code to ${what}:</p><p style="font-size:32px;letter-spacing:6px"><b>${code}</b></p>
<p>It expires in 10 minutes. If you didn't request it, ignore this email.</p>`),
  };
}

const itemsTable = (items) =>
  `<table style="width:100%;border-collapse:collapse">${items
    .map((i) => `<tr><td>${esc(i.name)} × ${i.quantity}</td><td style="text-align:right">${som(i.unit_price * i.quantity)}</td></tr>`)
    .join('')}</table>`;

export function orderPaidEmail(order, items, qrPng) {
  return {
    subject: `Order #${order.id} confirmed — show this QR at pickup`,
    text: `Thanks! Order #${order.id} is paid (${som(order.total)}).\nPickup code: ${order.pickup_code}\nShow the QR code or this code at the counter.`,
    html: layout(`<p>Thanks! Your order <b>#${order.id}</b> is paid.</p>${itemsTable(items)}
<p><b>Total: ${som(order.total)}</b></p><p>Show this QR code at the counter:</p>
<p><img src="cid:pickup-qr" width="220" height="220" alt="Pickup QR code"></p>
<p>Or tell the barista this code: <b>${order.pickup_code}</b></p>`),
    attachments: [{ filename: 'pickup-qr.png', content: qrPng, type: 'image/png', content_id: 'pickup-qr' }],
  };
}

export function receiptEmail(order, items, receiptUrl) {
  return {
    subject: `Receipt for order #${order.id}`,
    text: `Order #${order.id} picked up. Total ${som(order.total)}.${receiptUrl ? `\nFiscal receipt: ${receiptUrl}` : ''}\nEnjoy!`,
    html: layout(`<p>Your order <b>#${order.id}</b> was picked up. Enjoy!</p>${itemsTable(items)}
<p><b>Total paid: ${som(order.total)}</b></p>
${receiptUrl ? `<p><a href="${esc(receiptUrl)}">View fiscal receipt</a></p>` : ''}`),
  };
}
