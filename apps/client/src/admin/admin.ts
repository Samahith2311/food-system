import '../lunch/lunch.css';
import { clear, el } from '../ui/dom';
import { renderLunchAdmin } from '../lunch/adminLunch';

/** Stand-in admin page: admin token (kept in memory), then the Lunch section. */
export function mountAdmin(root: HTMLElement): void {
  const token = el('input', { id: 'admin-token', type: 'password', autocomplete: 'off', spellcheck: 'false' });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Open admin');
  const form = el(
    'form',
    { class: 'form admin-login' },
    el('span', { class: 'micro' }, 'For organisers'),
    el('h1', {}, 'Admin'),
    el('label', { class: 'field', for: 'admin-token' }, el('span', { class: 'field-label' }, 'Admin token'), token),
    button,
  );
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const holder = el('main', { class: 'admin-page' });
    clear(root);
    root.append(holder);
    renderLunchAdmin(holder, token.value.trim());
  });
  clear(root);
  root.append(el('main', { class: 'login-screen' }, form));
}
