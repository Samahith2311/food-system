// Path routing (no framework). The game itself stays laptop-only; /lunch/* is the phone feature.
import { registerPwa } from './pwa';

registerPwa();
const root = document.getElementById('app') as HTMLElement;
const path = location.pathname.replace(/\/+$/, '') || '/';

async function route(): Promise<void> {
  if (path === '/lunch/scan') {
    const m = await import('./lunch/scanner');
    m.mountScanner(root);
  } else if (path.startsWith('/lunch/')) {
    const token = decodeURIComponent(path.slice('/lunch/'.length));
    const m = await import('./lunch/pass');
    m.mountPass(root, { kind: 'token', token });
  } else if (path === '/lunch') {
    const m = await import('./lunch/login');
    m.mountLunchLogin(root);
  } else if (path === '/admin') {
    const m = await import('./admin/admin');
    m.mountAdmin(root);
  } else {
    root.textContent = 'Event game';
  }
}

route().catch((err) => {
  console.error(err);
  root.textContent = 'Something went wrong. Reload the page.';
});
