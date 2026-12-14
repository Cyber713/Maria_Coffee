// Staff: today's orders in three columns (new, preparing, ready) and hand-over by pickup code. Refreshes every 10 s.
const NEXT = { paid: ['preparing', 'Start preparing'], preparing: ['ready', 'Mark ready'] };

async function loadQueue() {
  const orders = await api('/orders?scope=today');
  for (const status of ['paid', 'preparing', 'ready']) {
    const column = orders.filter((o) => o.status === status).reverse(); // oldest first
    document.querySelector('#count-' + status).textContent = column.length;
    document.querySelector('#' + status).innerHTML = column.map((o) => `
      <div class="card card-body mb-2">
        <div class="d-flex justify-content-between">
          <b>#${o.id} · ${esc(o.customerName)}</b>
          <small class="text-muted">${new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
        </div>
        <ul class="ps-3 my-2">${o.items.map((i) => `<li>${esc(i.name)} × ${i.quantity}</li>`).join('')}</ul>
        ${NEXT[status]
          ? `<button class="btn btn-brand" data-id="${o.id}" data-next="${NEXT[status][0]}">${NEXT[status][1]}</button>`
          : '<small class="text-success">Waiting for the customer</small>'}
      </div>`).join('') || '<p class="text-muted small">Nothing here</p>';
  }
  document.querySelector('#updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

document.querySelector('.row').onclick = async (e) => {
  const { id, next } = e.target.dataset;
  if (!id) return;
  e.target.disabled = true; // no double clicks
  await api(`/orders/${id}/status`, 'PATCH', { status: next }).catch((err) => notify(err.message));
  loadQueue();
};

document.querySelector('#pickup').onsubmit = async (e) => {
  e.preventDefault();
  const input = e.target.elements.code;
  try {
    const o = await api(`/pickup/${input.value.toUpperCase()}/redeem`, 'POST');
    notify(`Order #${o.id} handed over ✓ Receipt emailed to the customer.`, 'success');
    e.target.reset();
    loadQueue();
  } catch (err) {
    notify(err.message);
  }
  input.focus(); // ready for the next customer
};

loadQueue().catch((err) => notify(err.message));
setInterval(() => loadQueue().catch(() => {}), 10000); // a failed refresh just waits for the next one
