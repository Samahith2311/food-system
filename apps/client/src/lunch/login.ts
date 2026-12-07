import './lunch.css';
import { ApiError, login } from './api';
import { clear, el, svg } from '../ui/dom';
import { mountPass } from './pass';

/** /lunch: leader logs in with the normal game login, then sees the same pass page. */
export function mountLunchLogin(root: HTMLElement): void {
  const name = el('input', { id: 'leader-team', type: 'text', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false' });
  const pass = el('input', { id: 'leader-password', type: 'password', autocomplete: 'current-password' });
  const error = el('p', { class: 'error', 'aria-live': 'polite' });
  const button = el('button', { class: 'btn', type: 'submit' }, 'Open my pass');
  const ticket = svg('0 0 24 24', [['path', { d: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 16.5V14a2 2 0 0 0 0-4z' }], ['path', { d: 'M14 6.5v11', 'stroke-dasharray': '2 2' }]]);

  const form = el(
    'form',
    { class: 'form ticket-login' },
    el('div', { class: 'login-badge' }, ticket, el('span', { class: 'micro' }, 'For team leaders')),
    el('h1', {}, 'Team leader login'),
    el('p', { class: 'lede' }, 'Use your team name and password to open your lunch pass.'),
    el('label', { class: 'field', for: 'leader-team' }, el('span', { class: 'field-label' }, 'Team name'), name),
    el('label', { class: 'field', for: 'leader-password' }, el('span', { class: 'field-label' }, 'Password'), pass),
    button,
    error,
    el('div', { class: 'perf', 'aria-hidden': 'true' }),
    el('a', { class: 'link', href: '/lunch/scan' }, 'Volunteer? Open the scanner'),
  );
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
  root.append(el('main', { class: 'login-screen' }, form));
}
