import '../lunch/lunch.css';
import { clear, el } from '../ui/dom';
import { renderLunchAdmin } from '../lunch/adminLunch';

/** Stand-in admin page: admin token (kept in memory), then the Lunch section. */
export function mountAdmin(root: HTMLElement): void {
  const token = el('input', { type: 'password', placeholder: 'Admin token', autocomplete: 'off' });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Open admin');
  const form = el('form', { class: 'form' }, el('h1', {}, 'Admin'), token, button);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const holder = el('div');
    clear(root);
    root.append(holder);
    renderLunchAdmin(holder, token.value.trim());
  });
  clear(root);
  root.append(form);
}
