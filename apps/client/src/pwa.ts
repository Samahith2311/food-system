// Installable app (PWA): registers the service worker and offers an "Install app" button.
// Android/Chrome/Edge: the button opens the browser's own install prompt.
// iPhone/iPad (Safari has no prompt): the button shows how to use Share > Add to Home Screen.
// Nothing is shown when the app is already installed and running from the home screen.
import { el, svg } from './ui/dom';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** The leader's own pass link, remembered on their phone so the installed app (which opens at /lunch) can find it. */
const PASS_KEY = 'lunch.passLink';
export const savedPass = {
  get(): string | null {
    try {
      return localStorage.getItem(PASS_KEY);
    } catch {
      return null;
    }
  },
  set(path: string): void {
    try {
      localStorage.setItem(PASS_KEY, path);
    } catch {
      /* private mode or storage off: nothing to remember */
    }
  },
  forget(path: string): void {
    try {
      if (localStorage.getItem(PASS_KEY) === path) localStorage.removeItem(PASS_KEY);
    } catch {
      /* ignore */
    }
  },
};

export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function registerPwa(): void {
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    deferred = ev as InstallPrompt;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
  // Only in a production build and on https or localhost (browsers refuse service workers elsewhere).
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[pwa] service worker not registered', err));
    });
  }
}

/** "Install app" button for login screens. Hides itself when installing is not possible or already done. */
export function installButton(tone: 'light' | 'dark' = 'light'): HTMLElement {
  const icon = svg('0 0 24 24', [['path', { d: 'M12 4v11M7.5 10.5L12 15l4.5-4.5' }], ['path', { d: 'M5 19h14' }]]);
  const button = el('button', { class: `install-btn ${tone}`, type: 'button' }, icon, el('span', {}, 'Install app'));
  const help = el(
    'p',
    { class: `install-help ${tone}`, hidden: true, role: 'note' },
    'On iPhone: tap the Share button in Safari, then "Add to Home Screen".',
  );
  const box = el('div', { class: 'install' }, button, help);
  const update = () => {
    box.hidden = isStandalone() || (!deferred && !isIos());
  };
  button.addEventListener('click', async () => {
    if (deferred) {
      const ev = deferred;
      deferred = null;
      await ev.prompt();
      await ev.userChoice.catch(() => undefined);
      update();
    } else {
      help.hidden = !help.hidden;
    }
  });
  listeners.add(update);
  update();
  return box;
}
