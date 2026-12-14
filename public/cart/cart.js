// Cart: change quantities, see the total, pay. "Pay" creates the order and opens the Multicard payment page.
const list = document.querySelector('#list');
const pay = document.querySelector('#pay');

function render() {
  const items = cart();
  const total = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  list.innerHTML = items.map((i) => `
    <li class="list-group-item d-flex align-items-center gap-3">
      <div class="tile small"><img src="${esc(i.imageUrl || '/img/coffee.svg')}" alt=""></div>
      <span class="me-auto"><b>${esc(i.name)}</b><br><small class="text-muted">${som(i.price)} each</small></span>
      <div class="stepper">
        <button data-id="${i.id}" data-step="-1" aria-label="One less ${esc(i.name)}">−</button>
        <span>${i.qty}</span>
        <button data-id="${i.id}" data-step="1" aria-label="One more ${esc(i.name)}">+</button>
      </div>
      <b class="line-total text-end">${som(i.price * i.qty)}</b>
    </li>`).join('');
  document.querySelector('#total').textContent = som(total);
  document.querySelector('#summary').hidden = !items.length;
  document.querySelector('#empty').hidden = items.length > 0;
  pay.textContent = localStorage.token ? `Pay ${som(total)}` : 'Log in to pay';
}

list.onclick = (e) => {
  const { id, step } = e.target.dataset;
  const item = cart().find((i) => i.id == id);
  if (!item) return;
  changeCart(item, Number(step));
  render();
  document.querySelector(`[data-id="${id}"][data-step="${step}"]`)?.focus();
};

pay.onclick = async () => {
  if (!localStorage.token) return (location.href = '/login/'); // login sends the customer back here
  pay.disabled = true;
  pay.textContent = 'Opening the payment page…';
  try {
    const items = cart().map((i) => ({ productId: i.id, quantity: i.qty }));
    const order = await api('/orders', 'POST', { items });
    localStorage.removeItem('cart');
    location.href = order.checkoutUrl;
  } catch (err) {
    notify(err.message);
    pay.disabled = false;
    render();
  }
};

render();
// Names and prices are loaded again from the server, so the total shown is what will be charged;
// products that left the menu drop out of the cart
api('/products').then((products) => {
  const fresh = cart().flatMap((i) => {
    const p = products.find((x) => x.id === i.id);
    return p ? [{ ...i, name: p.name, price: p.price, imageUrl: p.imageUrl }] : [];
  });
  localStorage.cart = JSON.stringify(fresh);
  showCartCount();
  render();
});
