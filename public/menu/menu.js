// Product grid with a category filter. Each card has − / + for the cart; a bar at the bottom leads to the cart.
Promise.all([api('/products'), api('/categories')]).then(([products, categories]) => {
  let category = 0; // 0 = all

  function render() {
    const items = cart();
    document.querySelector('#categories').innerHTML = [{ id: 0, name: 'All' }, ...categories].map((c) => `
      <button class="btn ${c.id === category ? 'btn-dark' : 'btn-outline-brand'}" data-category="${c.id}"
              aria-pressed="${c.id === category}">${esc(c.name)}</button>`).join('');

    document.querySelector('#list').innerHTML = products.filter((p) => !category || p.categoryId === category).map((p) => {
      const qty = items.find((i) => i.id === p.id)?.qty || 0;
      return `
      <div class="col">
        <article class="card h-100 p-2">
          <div class="tile"><img src="${esc(p.imageUrl || '/img/coffee.svg')}" alt=""></div>
          <div class="d-flex flex-column flex-grow-1 p-2">
            <b>${esc(p.name)}</b>
            <small class="text-muted flex-grow-1">${esc(p.description)}</small>
            <div class="fw-bold my-2">${som(p.price)}</div>
            ${qty
              ? `<div class="stepper">
                   <button data-id="${p.id}" data-step="-1" aria-label="One less ${esc(p.name)}">−</button>
                   <span>${qty}</span>
                   <button data-id="${p.id}" data-step="1" aria-label="One more ${esc(p.name)}">+</button>
                 </div>`
              : `<button class="btn btn-outline-brand" data-id="${p.id}" data-step="1" aria-label="Add ${esc(p.name)}">Add</button>`}
          </div>
        </article>
      </div>`;
    }).join('');

    const count = items.reduce((n, i) => n + i.qty, 0);
    const bar = document.querySelector('#cartBar');
    bar.hidden = !count;
    bar.textContent = `View cart · ${count} item${count > 1 ? 's' : ''} · ${som(items.reduce((sum, i) => sum + i.price * i.qty, 0))}`;
  }

  document.querySelector('main').onclick = (e) => {
    const { category: c, id, step } = e.target.dataset;
    if (c === undefined && !id) return;
    if (c !== undefined) category = Number(c);
    const p = products.find((x) => x.id == id);
    if (p) changeCart(p, Number(step));
    render();
    // the list was redrawn: put keyboard focus back on the same button (or on "Add" if − removed the product)
    const button = (s) => document.querySelector(`[data-id="${id}"][data-step="${s}"]`);
    if (p) (button(step) || button(1)).focus();
  };

  render();
}).catch((err) => (document.querySelector('#list').textContent = err.message));
