// Log in with email + password; the token is kept in localStorage.
const form = document.querySelector('#form');

form.onsubmit = async (e) => {
  e.preventDefault();
  const { email, password } = form.elements;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const { token, user } = await api('/auth/login', 'POST', { email: email.value, password: password.value });
    localStorage.token = token;
    localStorage.role = user.role;
    // staff go to their pages; a customer who was paying goes back to the cart
    location.href = { admin: '/admin/', staff: '/staff/' }[user.role] || (cart().length ? '/cart/' : '/menu/');
  } catch (err) {
    // email not verified yet: the server sent a new code, enter it on the register page
    if (err.code === 'EMAIL_NOT_VERIFIED') return (location.href = '/register/?email=' + encodeURIComponent(email.value));
    notify(err.message);
    button.disabled = false;
  }
};
