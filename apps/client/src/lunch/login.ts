import './lunch.css';
import { ApiError, login } from './api';
import { clear, el } from '../ui/dom';
import { mountPass } from './pass';

/** /lunch: leader logs in with the normal game login, then sees the same pass page. */
export function mountLunchLogin(root: HTMLElement): void {
  const name = el('input', { type: 'text', placeholder: 'Team name', autocomplete: 'username', autocapitalize: 'off' });
  const pass = el('input', { type: 'password', placeholder: 'Password', autocomplete: 'current-password' });
  const error = el('div', { class: 'error' });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Open my pass');

  const form = el('form', { class: 'form' }, el('h1', {}, 'Lunch pass'), name, pass, button, error);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    button.disabled = true;
    error.textContent = '';
    try {
      const session = await login(name.value.trim(), pass.value);
      clear(root);
      mountPass(root, { kind: 'me', session });
    } catch (err) {
      error.textContent = err instanceof ApiError && err.status === 401 ? 'Wrong team name or password' : 'Cannot reach the server';
      button.disabled = false;
    }
  });
  clear(root);
  root.append(form);
}
