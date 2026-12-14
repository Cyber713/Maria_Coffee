// Admin sales: totals, revenue per day and best sellers of the last 7 days.
api('/sales').then(({ days, topProducts }) => {
  const revenue = days.reduce((sum, d) => sum + d.revenue, 0);
  const orders = days.reduce((sum, d) => sum + d.orders, 0);
  document.querySelector('#revenue').textContent = som(revenue);
  document.querySelector('#orders').textContent = orders;
  document.querySelector('#average').textContent = orders ? som(Math.round(revenue / orders)) : '—';

  document.querySelector('#days').innerHTML =
    days.map((d) => `<tr><td>${d.day}</td><td class="text-end">${d.orders}</td><td class="text-end">${som(d.revenue)}</td></tr>`).join('') ||
    '<tr><td colspan="3" class="text-muted">No sales yet</td></tr>';
  document.querySelector('#top').innerHTML =
    topProducts.map((p) => `<li class="list-group-item d-flex"><span class="ms-2 me-auto">${esc(p.name)}</span><b>${p.sold} sold</b></li>`).join('') ||
    '<li class="list-group-item text-muted">No sales yet</li>';
}).catch((err) => notify(err.message));
