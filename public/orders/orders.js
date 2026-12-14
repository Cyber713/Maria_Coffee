// My orders: status, progress, pickup QR code. Refreshes by itself while an order is still in progress.
const list = document.querySelector('#list');
let timer; // one refresh timer at a time
const STEP = { paid: 1, preparing: 2, ready: 3 };
const HINT = {
  pending_payment: "We haven't received the payment yet. If you just paid, wait a few seconds.",
  paid: 'We got your order and will start preparing it soon.',
  preparing: 'Your order is being prepared.',
  ready: 'Your order is ready! Show this QR code at the counter.',
};

async function load() {
  const orders = await api('/orders');
  list.innerHTML = orders.map((o) => `
    <article class="card card-body mb-3">
      <div class="d-flex justify-content-between align-items-center">
        <h2 class="h5 mb-0">Order #${o.id}</h2>${badge(o.status)}
      </div>
      <small class="text-muted mb-2">${new Date(o.createdAt).toLocaleString()}</small>
      ${HINT[o.status] ? `<p class="mb-2">${HINT[o.status]}</p>` : ''}
      ${STEP[o.status] ? `
        <ol class="steps">${['Paid', 'Preparing', 'Ready'].map((s, i) => `<li class="${i < STEP[o.status] ? 'done' : ''}">${s}</li>`).join('')}</ol>
        <div class="tile text-center p-3 mb-3">
          <img src="${o.qr}" alt="Pickup QR code for order ${o.id}" class="qr">
          <div class="code fs-4">${o.pickupCode}</div>
          <small class="text-muted">or tell the barista this code</small>
        </div>` : ''}
      <ul class="list-unstyled mb-2">${o.items.map((i) => `
        <li class="d-flex justify-content-between"><span>${esc(i.name)} × ${i.quantity}</span><span>${som(i.unitPrice * i.quantity)}</span></li>`).join('')}
        <li class="d-flex justify-content-between fw-bold border-top mt-1 pt-1"><span>Total</span><span>${som(o.total)}</span></li>
      </ul>
      ${o.status === 'pending_payment' ? `
        <div class="d-flex gap-2">
          ${o.payUrl ? `<a class="btn btn-sm btn-brand" href="${esc(o.payUrl)}">Pay now</a>` : ''}
          <button class="btn btn-sm btn-outline-danger" data-id="${o.id}">Cancel order</button>
        </div>` : ''}
    </article>`).join('') || `
    <div class="text-center py-5"><p>No orders yet.</p><a class="btn btn-brand" href="/menu/">Browse the menu</a></div>`;

  // keep the page fresh while something can still change (payment arriving, barista moving the order)
  clearTimeout(timer);
  if (orders.some((o) => STEP[o.status] || o.status === 'pending_payment')) timer = setTimeout(refresh, 15000);
}
const refresh = () => load().catch((err) => notify(err.message));

list.onclick = async (e) => {
  const { id } = e.target.dataset;
  if (!id || !confirm(`Cancel order #${id}?`)) return;
  await api(`/orders/${id}/cancel`, 'POST').catch((err) => notify(err.message));
  refresh();
};

refresh();
