// Create an account, then enter the 6-digit code from the email. ?email=... opens straight at the code step.
const form = document.querySelector('#form');
const otp = document.querySelector('#otp');
let email = new URLSearchParams(location.search).get('email');

function showCodeStep() {
  form.hidden = true;
  otp.hidden = false;
  otp.elements.code.focus();
  notify(`We emailed a 6-digit code to ${email}. It works for 10 minutes.`, 'info');
}
if (email) showCodeStep();

form.onsubmit = async (e) => {
  e.preventDefault();
  const f = form.elements;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    await api('/auth/register', 'POST', { fullName: f.fullName.value, email: f.email.value, password: f.password.value });
    email = f.email.value;
    showCodeStep();
  } catch (err) {
    notify(err.message);
  }
  button.disabled = false;
};

otp.onsubmit = async (e) => {
  e.preventDefault();
  try {
    const { token, user } = await api('/auth/verify-email', 'POST', { email, code: otp.elements.code.value });
    localStorage.token = token;
    localStorage.role = user.role;
    location.href = cart().length ? '/cart/' : '/menu/';
  } catch (err) {
    notify(err.message);
  }
};
