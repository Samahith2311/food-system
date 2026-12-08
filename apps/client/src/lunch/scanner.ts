import './lunch.css';
import './scanner.css';
import { redeem, redeemManual, searchTeams, undoScan, type ScanReply } from './api';
import { CameraProblem, cameraProblemText, startCamera } from './camera';
import { clear, el, svg } from '../ui/dom';
import { installButton } from '../pwa';

const RESULT_MS = 1500;
const REPEAT_IGNORE_MS = 3000;
const MAX_STEP = 4; // a team has 4 portions in total, so one scan never takes more

type Session = { pin: string; scanner: string };

function timeOf(ms: number | null | undefined): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Text for the red full-screen result: a short title and one plain sentence. */
export function reasonText(r: ScanReply): { title: string; sub: string } {
  switch (r.reason) {
    case 'expired':
      return { title: 'Code expired', sub: 'Ask them to show the live pass, not a screenshot.' };
    case 'no_portions_left':
      return {
        title: r.teamName || 'Used up',
        sub: r.left && r.left > 0 ? `Only ${r.left} left. Lower the count and scan again.` : `All portions used${r.lastScanAt ? `, last at ${timeOf(r.lastScanAt)}` : ''}.`,
      };
    case 'bad_code':
      return { title: 'Bad code', sub: 'This is not a valid lunch pass.' };
    case 'no_team':
      return { title: 'No such team', sub: 'Check the name and search again.' };
    case 'ambiguous':
      return { title: 'Several teams match', sub: 'Pick one from the list.' };
    case 'bad_pin':
      return { title: 'Wrong PIN', sub: 'Reload the page and enter the PIN again.' };
    default:
      return { title: 'Not accepted', sub: r.reason || 'Try again.' };
  }
}

type ResultKind = 'ok' | 'bad' | 'info';
type ResultContent = { title: string; count?: number; sub?: string; small?: string };
type ResultView = { show(kind: ResultKind, content: ResultContent): Promise<void> };

const RESULT_WORD: Record<ResultKind, string> = { ok: 'Accepted', bad: 'Not accepted', info: 'Undone' };

/** Full-screen result for 1.5 seconds: colour, a drawn icon and words, never colour alone. */
function buildResult(): { node: HTMLElement; api: ResultView } {
  const icons: Record<ResultKind, SVGSVGElement> = {
    ok: svg('0 0 48 48', [['path', { d: 'M12 25l8 8 16-17' }]]),
    bad: svg('0 0 48 48', [['path', { d: 'M15 15l18 18M33 15L15 33' }]]),
    info: svg('0 0 48 48', [['path', { d: 'M19 27l-8-8 8-8' }], ['path', { d: 'M11 19h17a9 9 0 0 1 0 18h-6' }]]),
  };
  const word = el('span', { class: 'sr-only' });
  const badge = el('div', { class: 'result-badge' });
  const big = el('div', { class: 'big' });
  const countN = el('span', { class: 'count-n' });
  const count = el('div', { class: 'count' }, countN, el('span', { class: 'count-l' }, 'left'));
  const sub = el('div', { class: 'sub' });
  const small = el('div', { class: 'small' });
  const node = el('div', { class: 'result', 'aria-live': 'assertive', 'aria-atomic': 'true' }, word, badge, big, count, sub, small);
  const api: ResultView = {
    show(kind, c) {
      node.className = `result show ${kind}`;
      word.textContent = RESULT_WORD[kind];
      badge.replaceChildren(icons[kind]);
      big.textContent = c.title;
      count.hidden = c.count === undefined;
      countN.textContent = c.count === undefined ? '' : String(c.count);
      sub.textContent = c.sub ?? '';
      small.textContent = c.small ?? '';
      if (kind === 'ok') navigator.vibrate?.(80);
      else navigator.vibrate?.([120, 60, 120]);
      return new Promise((resolve) =>
        setTimeout(() => {
          node.classList.remove('show');
          resolve();
        }, RESULT_MS),
      );
    },
  };
  return { node, api };
}

function buildStepper(): { node: HTMLElement; get(): number; reset(): void } {
  let n = 1;
  const num = el('div', { class: 'n', 'aria-live': 'polite' }, '1');
  const cap = el('div', { class: 'cap' }, 'portion');
  const minus = el('button', { type: 'button', 'aria-label': 'Fewer portions', onclick: () => set(n - 1) }, svg('0 0 24 24', [['path', { d: 'M5 12h14' }]]));
  const plus = el('button', { type: 'button', 'aria-label': 'More portions', onclick: () => set(n + 1) }, svg('0 0 24 24', [['path', { d: 'M5 12h14M12 5v14' }]]));
  const set = (v: number) => {
    n = Math.max(1, Math.min(MAX_STEP, v));
    num.textContent = String(n);
    cap.textContent = n === 1 ? 'portion' : 'portions';
    minus.disabled = n <= 1;
    plus.disabled = n >= MAX_STEP;
  };
  set(1);
  const node = el('div', { class: 'stepper', role: 'group', 'aria-label': 'Portions for this scan' }, minus, el('div', { class: 'stepper-mid' }, num, cap), plus);
  return { node, get: () => n, reset: () => set(1) };
}

/** Camera preview with the reticle. A blocked or missing camera removes the preview and calls onFail with a plain sentence. */
function buildCameraPanel(onRaw: (text: string) => void, onFail: (text: string) => void): { node: HTMLElement; stop(): void } {
  const video = el('video', { playsinline: true, muted: true, autoplay: true });
  const note = el('div', { class: 'cam-note' }, 'Starting camera');
  const reticle = el('div', { class: 'reticle', 'aria-hidden': 'true' }, el('i', { class: 'tl' }), el('i', { class: 'tr' }), el('i', { class: 'bl' }), el('i', { class: 'br' }));
  const viewport = el('div', { class: 'viewport' }, video, reticle, note);
  let stopper: { stop(): void } | null = null;
  startCamera(video, onRaw)
    .then((s) => {
      stopper = s;
      note.remove();
    })
    .catch((err) => {
      const kind = err instanceof CameraProblem ? err.kind : 'failed';
      note.remove();
      video.remove();
      reticle.remove();
      onFail(cameraProblemText(kind));
    });
  return { node: viewport, stop: () => stopper?.stop() };
}

type RedeemRunner = (run: () => Promise<{ status: number; data: ScanReply }>) => Promise<void>;

/** Type-the-code box and team search box for the manual path. */
function buildManualPanel(session: Session, count: () => number, run: RedeemRunner): HTMLElement {
  const code = el('input', { id: 'manual-code', class: 'code-input', type: 'text', inputmode: 'text', maxlength: '8', placeholder: 'ABC234', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'go' });
  const go = el('button', { class: 'btn', type: 'submit' }, 'Use code');
  const codeForm = el('form', { class: 'row code-form' }, code, go);
  codeForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const typed = code.value.trim();
    if (!typed) return;
    code.value = '';
    void run(() => redeemManual(session.pin, { shortCode: typed }, count(), session.scanner));
  });

  const search = el('input', { id: 'manual-search', class: 'search-input', type: 'search', placeholder: 'Team name', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const matches = el('div', { class: 'matches' });
  let timer: number | undefined;
  search.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      const q = search.value.trim();
      clear(matches);
      if (q.length < 2) return;
      try {
        const { data } = await searchTeams(session.pin, q);
        for (const t of data.teams ?? []) {
          matches.append(
            el(
              'button',
              {
                class: 'match',
                type: 'button',
                onclick: () => {
                  clear(matches);
                  search.value = '';
                  void run(() => redeemManual(session.pin, { teamQuery: t.name }, count(), session.scanner));
                },
              },
              el('span', { class: 'match-name' }, t.name),
              el('span', { class: t.left > 0 ? 'match-left' : 'match-left none' }, `${t.left} left`),
            ),
          );
        }
      } catch {
        matches.append(el('p', { class: 'match-note' }, 'Cannot reach the server'));
      }
    }, 250);
  });

  return el(
    'div',
    { class: 'manual' },
    el('label', { class: 'field-label', for: 'manual-code' }, 'Type the 6-character code'),
    codeForm,
    el('label', { class: 'field-label', for: 'manual-search' }, 'Or search the team'),
    search,
    el('p', { class: 'hint' }, 'A team picked from the list is logged as a manual scan.'),
    matches,
  );
}

/** Portions this phone has served in this session, from results already received (nothing extra is fetched). */
function tallyText(n: number): string {
  return `Served on this phone: ${n} ${n === 1 ? 'portion' : 'portions'}`;
}

function showScanner(root: HTMLElement, session: Session): void {
  const result = buildResult();
  const stepper = buildStepper();
  const undo = el('button', { class: 'undo', type: 'button', disabled: true, 'aria-label': 'Undo last scan' }, svg('0 0 24 24', [['path', { d: 'M9 14L4 9l5-5' }], ['path', { d: 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11' }]]), el('span', {}, 'Undo'));
  const tally = el('p', { class: 'tally' }, tallyText(0));
  let served = 0;
  let busy = false;
  let last: { scanId: number; teamName: string; count: number } | null = null;
  let lastRaw = { text: '', at: 0 };

  const addServed = (n: number) => {
    served = Math.max(0, served + n);
    tally.textContent = tallyText(served);
  };

  const run: RedeemRunner = async (call) => {
    if (busy) return;
    busy = true;
    const count = stepper.get();
    try {
      const { data } = await call();
      if (data.ok && data.scanId) {
        last = { scanId: data.scanId, teamName: data.teamName ?? '', count };
        undo.disabled = false;
        stepper.reset();
        addServed(count);
        await result.api.show('ok', { title: data.teamName || 'OK', count: data.left ?? 0, small: count > 1 ? `${count} portions taken` : '' });
      } else {
        const t = reasonText(data);
        await result.api.show('bad', { title: t.title, sub: t.sub, small: (data.matches ?? []).join(', ') });
      }
    } catch {
      await result.api.show('bad', { title: 'Network error', sub: 'Check the connection and try again.' });
    } finally {
      busy = false;
    }
  };

  /** Same QR read again within 3 s is ignored; holding the phone there keeps extending the ignore. */
  const onRaw = (text: string) => {
    const now = performance.now();
    if (text === lastRaw.text && now - lastRaw.at < REPEAT_IGNORE_MS) {
      lastRaw.at = now;
      return;
    }
    if (busy) return;
    lastRaw = { text, at: now };
    void run(() => redeem(session.pin, text, stepper.get(), session.scanner));
  };

  undo.addEventListener('click', async () => {
    if (!last || busy) return;
    busy = true;
    const target = last;
    try {
      const { data } = await undoScan(session.pin, target.scanId, session.scanner);
      if (data.ok) {
        last = null;
        undo.disabled = true;
        addServed(-target.count);
        await result.api.show('info', { title: 'Undone', count: data.left ?? 0, sub: target.teamName });
      } else {
        await result.api.show('bad', { title: 'Cannot undo', sub: data.reason === 'already_undone' ? 'This scan was already undone.' : 'Try again.' });
      }
    } catch {
      await result.api.show('bad', { title: 'Network error', sub: 'Check the connection and try again.' });
    } finally {
      busy = false;
    }
  });

  // Manual sheet: slides up above the dock. It opens by itself (and stays open) when the camera fails.
  const manual = buildManualPanel(session, stepper.get, run);
  const close = el('button', { class: 'sheet-close', type: 'button', 'aria-label': 'Close manual entry' }, svg('0 0 24 24', [['path', { d: 'M6 6l12 12M18 6L6 18' }]]));
  const sheet = el(
    'section',
    { class: 'sheet', id: 'manual-panel', 'aria-labelledby': 'manual-title' },
    el('div', { class: 'sheet-head' }, el('h2', { class: 'sheet-title', id: 'manual-title' }, 'Type the code or find the team'), close),
    manual,
  );
  const toggle = el(
    'button',
    { class: 'manual-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'manual-panel' },
    svg('0 0 24 24', [['rect', { x: 2.5, y: 6, width: 19, height: 12, rx: 2 }], ['path', { d: 'M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M8 14h8' }]]),
    el('span', {}, 'Type code or find team'),
  );
  const screen = el('main', { class: 'scan' });
  const setOpen = (open: boolean, focus = true) => {
    screen.classList.toggle('manual-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!focus) return;
    if (open) manual.querySelector('input')?.focus();
    else toggle.focus();
  };
  toggle.addEventListener('click', () => setOpen(!screen.classList.contains('manual-open')));
  close.addEventListener('click', () => setOpen(false));
  screen.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && screen.classList.contains('manual-open') && !screen.classList.contains('no-camera')) setOpen(false);
  });

  const camera = buildCameraPanel(onRaw, (text) => {
    const alert = svg('0 0 24 24', [['path', { d: 'M12 3.5l9.5 16.5h-19z' }], ['path', { d: 'M12 10v4.5M12 17.5v.01' }]]);
    sheet.insertBefore(el('div', { class: 'cam-problem', role: 'alert' }, alert, el('p', {}, text)), manual);
    screen.classList.add('no-camera');
    setOpen(true, false);
  });
  window.addEventListener('pagehide', () => camera.stop());
  screen.append(
    camera.node,
    el('header', { class: 'scan-head' }, el('span', { class: 'scan-title' }, bracketsIcon(), 'Lunch scanner'), el('span', { class: 'scan-who' }, session.scanner)),
    el('section', { class: 'dock', 'aria-label': 'Scan controls' }, sheet, tally, el('div', { class: 'dock-row' }, stepper.node, undo), toggle),
  );
  clear(root);
  root.append(screen, result.node);
}

/** Corner-bracket viewfinder mark, used on the volunteer screens. */
function bracketsIcon(): SVGSVGElement {
  return svg('0 0 24 24', [['path', { d: 'M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15' }], ['path', { d: 'M8 12h8' }]]);
}

/** /lunch/scan: PIN and scanner name first. The PIN lives in memory only. */
export function mountScanner(root: HTMLElement): void {
  document.title = 'Lunch scanner';
  const pin = el('input', { id: 'scanner-pin', type: 'password', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'next' });
  const reveal = el('button', { class: 'reveal', type: 'button', 'aria-controls': 'scanner-pin', 'aria-pressed': 'false' }, 'Show');
  reveal.addEventListener('click', () => {
    const show = pin.type === 'password';
    pin.type = show ? 'text' : 'password';
    reveal.textContent = show ? 'Hide' : 'Show';
    reveal.setAttribute('aria-pressed', String(show));
  });
  const name = el('input', { id: 'scanner-name', type: 'text', autocomplete: 'off', maxlength: '40', autocapitalize: 'words', enterkeyhint: 'go' });
  const error = el('p', { class: 'error', 'aria-live': 'polite' });
  const button = el('button', { class: 'btn light', type: 'submit' }, 'Start scanning');
  const form = el(
    'form',
    { class: 'form staff-login' },
    el('div', { class: 'staff-head' }, el('span', { class: 'staff-badge' }, bracketsIcon(), 'For lunch volunteers'), el('h1', {}, 'Volunteer scanner')),
    el('p', { class: 'lede' }, 'Enter the PIN from the lunch desk. It is not saved on this phone.'),
    el('label', { class: 'field', for: 'scanner-pin' }, el('span', { class: 'field-label' }, 'Volunteer PIN'), el('span', { class: 'pin-row' }, pin, reveal)),
    el('label', { class: 'field', for: 'scanner-name' }, el('span', { class: 'field-label' }, 'Your name'), name),
    button,
    error,
    el('a', { class: 'link', href: '/lunch' }, 'Team leader? Open your pass'),
    installButton('dark'),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    button.disabled = true;
    error.textContent = '';
    try {
      const session: Session = { pin: pin.value.trim(), scanner: name.value.trim() || 'volunteer' };
      const { status } = await searchTeams(session.pin, '');
      if (status === 401) error.textContent = 'Wrong PIN';
      else if (status === 503) error.textContent = 'Lunch is switched off on the server (check .env)';
      else showScanner(root, session);
    } catch {
      error.textContent = 'Cannot reach the server';
    }
    button.disabled = false;
  });
  clear(root);
  root.append(el('main', { class: 'login-screen staff-screen' }, form));
}
