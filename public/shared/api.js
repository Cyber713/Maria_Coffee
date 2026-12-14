// Shared by every page: API calls with the saved login token, the top menu, the cart and small helpers.
async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.token || '') },
    body: body && JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => ({ error: 'Server error' }));
  // Not logged in or the token expired. (/auth is skipped: a wrong password is also a 401.)
  if (res.status === 401 && !path.startsWith('/auth')) logout();
  if (!res.ok) throw Object.assign(new Error(data.error), { code: data.code, status: res.status });
  return data;
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('role');
  location.href = '/login/';
}

const som = (tiyin) => (tiyin / 100).toLocaleString('ru-RU') + " so'm";
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const cart = () => {
  try {
    const value = JSON.parse(localStorage.cart || '[]');
    return Array.isArray(value) ? value.filter((i) =>
      i && Number.isInteger(i.id) && i.id > 0 &&
      Number.isInteger(i.qty) && i.qty > 0 &&
      Number.isInteger(i.price) && i.price >= 0
    ) : [];
  } catch {
    localStorage.removeItem('cart');
    return [];
  }
};

// Order status -> text and colour, used by the customer and the staff pages
const STATUS = {
  pending_payment: ['Awaiting payment', 'secondary'],
  paid: ['Paid', 'info'],
  preparing: ['Preparing', 'warning'],
  ready: ['Ready for pickup', 'success'],
  completed: ['Picked up', 'dark'],
  cancelled: ['Cancelled', 'danger'],
};
const badge = (status) => `<span class="badge text-bg-${STATUS[status][1]}">${STATUS[status][0]}</span>`;

// Show a message in the page's #msg box; empty text hides it
function notify(text, type = 'danger') {
  const box = document.querySelector('#msg');
  box.className = text ? `alert alert-${type}` : '';
  box.textContent = text;
}

// +1 / -1 of a product in the cart; quantity 0 removes it
function changeCart(product, step) {
  const items = cart();
  let item = items.find((i) => i.id === product.id);
  if (!item) items.push((item = { id: product.id, name: product.name, price: product.price, imageUrl: product.imageUrl, qty: 0 }));
  item.qty += step;
  localStorage.cart = JSON.stringify(items.filter((i) => i.qty > 0));
  showCartCount();
}

function showCartCount() {
  const el = document.querySelector('#cartCount');
  if (el) el.textContent = cart().reduce((n, i) => n + i.qty, 0) || '';
}

// ---------- top menu (customers and staff see different links) ----------
const role = localStorage.role;
const staffArea = /^\/(staff|admin)/.test(location.pathname);
// Only convenience: the server checks the role again on every request
if (staffArea && !['staff', 'admin'].includes(role)) location.href = '/login/';
if (location.pathname.startsWith('/admin') && role === 'staff') location.href = '/staff/';

const links = staffArea
  ? [['/staff/', 'Orders'], ...(role === 'admin' ? [['/admin/', 'Sales'], ['/admin/products/', 'Products']] : [])]
  : [['/menu/', 'Menu'], ...(localStorage.token ? [['/orders/', 'My orders']] : [])]; // orders need a login

document.querySelector('#nav').innerHTML = `
  <nav aria-label="Main">
    <a class="brand" href="${staffArea ? '/staff/' : '/menu/'}">maria<span>.</span></a>
    ${links.map(([href, text]) => `<a href="${href}" ${location.pathname === href ? 'aria-current="page"' : ''}>${text}</a>`).join('')}
    <span class="ms-auto"></span>
    ${staffArea ? '' : '<a href="/cart/" class="btn btn-sm btn-outline-brand">Cart <span id="cartCount" class="badge"></span></a>'}
    ${localStorage.token ? '<button id="logout" class="btn btn-sm btn-link">Log out</button>' : '<a href="/login/">Log in</a>'}
  </nav>`;
showCartCount();
const logoutButton = document.querySelector('#logout');
if (logoutButton) logoutButton.onclick = logout;
