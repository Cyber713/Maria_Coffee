// Admin products: table, add / edit in a modal <dialog>, delete.
const form = document.querySelector('#product');
const modal = document.querySelector('#modal');
const formMsg = document.querySelector('#formMsg');
let products = [];
let categories = {}; // id -> name

async function loadProducts() {
  products = await api('/products?all=1');
  document.querySelector('#products').innerHTML = products.map((p) => `
    <tr>
      <td><div class="tile small"><img src="${esc(p.imageUrl || '/img/coffee.svg')}" alt=""></div></td>
      <td>${esc(p.name)}</td>
      <td>${esc(categories[p.categoryId] || '')}</td>
      <td class="text-end text-nowrap">${som(p.price)}</td>
      <td>${p.isAvailable ? '<span class="badge text-bg-success">On menu</span>' : '<span class="badge text-bg-secondary">Hidden</span>'}</td>
      <td class="text-end text-nowrap">
        <button class="btn btn-sm btn-outline-brand" data-edit="${p.id}">Edit</button>
        <button class="btn btn-sm btn-outline-danger" data-delete="${p.id}">Delete</button>
      </td>
    </tr>`).join('');
}

// p = product to edit, or nothing for a new one
function openModal(p) {
  form.reset();
  formMsg.textContent = '';
  form.elements.id.value = p?.id || ''; // reset() doesn't clear hidden inputs
  document.querySelector('#modalTitle').textContent = p ? `Edit ${p.name}` : 'New product';
  if (p) {
    for (const key of ['name', 'description', 'categoryId', 'mxik', 'packageCode', 'imageUrl']) form.elements[key].value = p[key];
    form.elements.price.value = p.price / 100;
    form.elements.isAvailable.checked = p.isAvailable;
  }
  modal.showModal();
}

document.querySelector('#new').onclick = () => openModal();
document.querySelector('#close').onclick = () => modal.close();

document.querySelector('#products').onclick = async (e) => {
  const { edit, delete: del } = e.target.dataset;
  const p = products.find((x) => x.id == (edit || del));
  if (edit) openModal(p);
  if (del && confirm(`Delete "${p.name}"?`)) {
    try {
      await api(`/products/${del}`, 'DELETE');
      notify(`"${p.name}" deleted.`, 'success');
      loadProducts();
    } catch (err) {
      notify(err.message);
    }
  }
};

form.onsubmit = async (e) => {
  e.preventDefault();
  const f = form.elements;
  const body = {
    name: f.name.value,
    description: f.description.value,
    price: Math.round(f.price.value * 100), // so'm -> tiyin
    categoryId: Number(f.categoryId.value),
    mxik: f.mxik.value,
    packageCode: f.packageCode.value,
    imageUrl: f.imageUrl.value,
    isAvailable: f.isAvailable.checked,
  };
  const save = document.querySelector('#save');
  save.disabled = true;
  try {
    await api(f.id.value ? `/products/${f.id.value}` : '/products', f.id.value ? 'PUT' : 'POST', body);
    modal.close();
    notify(`"${body.name}" saved.`, 'success');
    loadProducts();
  } catch (err) {
    formMsg.textContent = err.message; // shown inside the modal so the admin can fix it
  }
  save.disabled = false;
};

// load categories first (for the table and the form), then the products
api('/categories').then((cats) => {
  categories = Object.fromEntries(cats.map((c) => [c.id, c.name]));
  form.elements.categoryId.innerHTML = cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  return loadProducts();
}).catch((err) => notify(err.message));
