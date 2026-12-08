import '../lunch/lunch.css';
import { clear, el } from '../ui/dom';
import { renderLunchAdmin } from '../lunch/adminLunch';
import { installButton } from '../pwa';

/** The token and who signed in live in memory only; Sign out drops them and shows the login again. */
function open(root: HTMLElement, token: string, who: string): void {
  const holder = el('main', { class: 'admin-page' });
  clear(root);
  root.append(holder);
  renderLunchAdmin(holder, token, { who, onSignOut: () => mountAdmin(root) });
}

/** Admin page: personal login (email + password), or the shared admin token. Kept in memory only. */
export function mountAdmin(root: HTMLElement): void {
  document.title = 'Lunch desk';
  const email = el('input', { id: 'admin-email', type: 'email', autocomplete: 'username', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', inputmode: 'email', enterkeyhint: 'next' });
  const password = el('input', { id: 'admin-password', type: 'password', autocomplete: 'current-password', enterkeyhint: 'go' });
  const token = el('input', { id: 'admin-token', type: 'password', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const error = el('div', { class: 'error', role: 'alert' });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Open admin');
  const personal = el(
    'div',
    { class: 'admin-fields' },
    el('label', { class: 'field', for: 'admin-email' }, el('span', { class: 'field-label' }, 'Email'), email),
    el('label', { class: 'field', for: 'admin-password' }, el('span', { class: 'field-label' }, 'Password'), password),
  );
  const shared = el('div', { class: 'admin-fields', hidden: true }, el('label', { class: 'field', for: 'admin-token' }, el('span', { class: 'field-label' }, 'Admin token'), token));
  let useToken = false;
  const toggle = el('button', { class: 'btn secondary', type: 'button' }, 'Use the admin token instead');
  toggle.addEventListener('click', () => {
    useToken = !useToken;
    personal.hidden = useToken;
    shared.hidden = !useToken;
    toggle.textContent = useToken ? 'Use email and password' : 'Use the admin token instead';
    error.textContent = '';
  });
  const form = el('form', { class: 'form admin-login' }, el('div', { class: 'desk-strip' }, 'For organisers'), el('h1', {}, 'Lunch desk'), personal, shared, error, button, toggle, installButton());
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    error.textContent = '';
    if (useToken) return open(root, token.value.trim(), 'Signed in with the admin token');
    button.disabled = true;
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.value, password: password.value }),
      });
      if (res.ok) return open(root, ((await res.json()) as { token: string }).token, `Signed in as ${email.value.trim()}`);
      error.textContent = res.status === 429 ? 'Too many tries. Wait a minute.' : 'Wrong email or password';
    } catch {
      error.textContent = 'Cannot reach the server';
    } finally {
      button.disabled = false;
    }
  });
  clear(root);
  root.append(el('main', { class: 'login-screen' }, form));
}
