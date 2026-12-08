import qrcode from 'qrcode-generator';
import './lunch.css';
import { ApiError, fetchPass, type PassPayload, type PassSource } from './api';
import { clear, el, setText, svg } from '../ui/dom';
import { savedPass } from '../pwa';

export const CODE_WINDOW_MS = 20_000;

const QR_CELL_PX = 8;
const QR_QUIET_MODULES = 4;

/** QR for the signed code. Error correction M, black on white, with a 4-module quiet zone drawn into the image. */
export function qrDataUrl(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createDataURL(QR_CELL_PX, QR_CELL_PX * QR_QUIET_MODULES);
}

type PassState = {
  pass: PassPayload | null;
  /** Server time at the moment of the last fetch, and performance.now() then. The phone clock is never used. */
  serverAtFetch: number;
  perfAtFetch: number;
  online: boolean;
  notFound: boolean;
};

function serverNow(st: PassState): number {
  return st.serverAtFetch + (performance.now() - st.perfAtFetch);
}

/** A code counts as live only until validUntil (server time). After that the QR is hidden. */
function isLive(st: PassState): boolean {
  return !!st.pass && serverNow(st) < st.pass.validUntil;
}

type View = {
  root: HTMLElement;
  team: HTMLElement;
  plates: HTMLElement;
  left: HTMLElement;
  frame: HTMLElement;
  img: HTMLImageElement;
  cover: HTMLElement;
  coverTitle: HTMLElement;
  coverSub: HTMLElement;
  timer: HTMLElement;
  fill: HTMLElement;
  secs: HTMLElement;
  clock: HTMLElement;
  short: HTMLElement;
  status: HTMLElement;
  chip: HTMLElement;
};

/** The pass is a sign plate: live strip with the server clock, team, QR tile, countdown bar, portions, backup code. */
function buildCardView(root: HTMLElement): View {
  const chip = el('span', { class: 'live-text' }, 'Connecting');
  const clock = el('span', { class: 'clock mono', 'aria-hidden': 'true' }, '--:--:--');
  const strip = el(
    'header',
    { class: 'strip' },
    el('span', { class: 'live-chip' }, el('span', { class: 'live-dot', 'aria-hidden': 'true' }), chip),
    clock,
    el('span', { class: 'strip-label' }, 'MOTHER · Lunch pass'),
  );
  const team = el('h1', { class: 'team' }, '');
  const img = el('img', { alt: 'Lunch pass QR code', draggable: 'false' });
  const coverTitle = el('div', { class: 'cover-title' }, 'Connecting');
  const coverSub = el('div', { class: 'cover-sub' }, '');
  const offlineIcon = svg('0 0 24 24', [['path', { d: 'M2.5 8.8a14 14 0 0 1 19 0M5.8 12.3a9 9 0 0 1 12.4 0M9.2 15.7a4 4 0 0 1 5.6 0' }], ['path', { d: 'M3 3l18 18' }]], 'icon cover-icon offline-icon');
  const voidIcon = svg('0 0 24 24', [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M8.5 8.5l7 7M15.5 8.5l-7 7' }]], 'icon cover-icon void-icon');
  const cover = el('div', { class: 'qr-cover' }, offlineIcon, voidIcon, coverTitle, coverSub);
  const frame = el('div', { class: 'qr-frame dead' }, img, cover);
  const fill = el('div', { class: 'timer-fill' });
  const secs = el('span', { class: 'secs mono' }, '--');
  const timer = el('div', { class: 'timer', 'aria-hidden': 'true' }, el('div', { class: 'timer-track' }, fill), secs);
  const plates = el('div', { class: 'plates', 'aria-hidden': 'true' });
  const left = el('div', { class: 'left-label', 'aria-live': 'polite' }, '');
  const short = el('div', { class: 'code-value mono' }, el('span', {}, '---'), el('span', {}, '---'));
  const status = el('div', { class: 'status', 'aria-live': 'polite' }, '');
  const card = el(
    'article',
    { class: 'card' },
    strip,
    team,
    el('div', { class: 'qr-slot' }, frame),
    timer,
    el('div', { class: 'portions' }, plates, left),
    el('div', { class: 'backup' }, el('span', { class: 'micro' }, 'Backup code'), short),
    status,
  );
  const pass = el('main', { class: 'pass' }, card);
  clear(root);
  root.append(pass);
  return { root: pass, team, plates, left, frame, img, cover, coverTitle, coverSub, timer, fill, secs, clock, short, status, chip };
}

/** One plate per portion. A used plate is struck through; one used while the page is open gets the strike animation. */
function renderPlates(view: View, portions: number, used: number): void {
  const key = `${portions}/${used}`;
  if (view.plates.dataset.key === key) return;
  const before = view.plates.dataset.used;
  const prevUsed = before === undefined ? used : Number(before);
  view.plates.dataset.key = key;
  view.plates.dataset.used = String(used);
  clear(view.plates);
  if (portions > 12) {
    view.plates.append(el('div', { class: 'plates-text' }, `${used} of ${portions} used`));
    return;
  }
  for (let i = 0; i < portions; i++) {
    const cls = i < used ? (i >= prevUsed ? 'plate used strike' : 'plate used') : 'plate';
    view.plates.append(el('span', { class: cls }));
  }
  if (used > prevUsed) {
    view.left.classList.remove('bump');
    void view.left.offsetWidth;
    view.left.classList.add('bump');
  }
}

/** Backup code in two groups of three ("K7Q 2MP"), dashes when there is no live code. */
function renderCode(node: HTMLElement, code: string): void {
  const text = code || '------';
  const half = Math.ceil(text.length / 2);
  const [a, b] = Array.from(node.children);
  setText(a, text.slice(0, half));
  setText(b, text.slice(half));
  node.classList.toggle('blank', !code);
  if (node.getAttribute('aria-label') !== text) node.setAttribute('aria-label', code || 'No code');
}

/** Countdown bar drains with the code window; it turns amber in the last 5 seconds. */
function renderTimer(view: View, msLeft: number, live: boolean): void {
  const frac = live ? Math.max(0, Math.min(1, msLeft / CODE_WINDOW_MS)) : 0;
  view.fill.style.transform = `scaleX(${frac.toFixed(3)})`;
  view.timer.classList.toggle('low', live && msLeft < 5000);
  setText(view.secs, live ? `${Math.max(0, Math.ceil(msLeft / 1000))} s` : '--');
}

/** Server time, ticking every second: a still screenshot shows a frozen clock. */
function renderClock(view: View, st: PassState): void {
  const text = st.pass ? new Date(serverNow(st)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '--:--:--';
  setText(view.clock, text);
}

function coverText(st: PassState): { title: string; sub: string } {
  if (st.notFound) return { title: 'Pass not found', sub: 'This link was replaced. Ask the lunch desk for the new one.' };
  if (!st.pass) return st.online ? { title: 'Connecting', sub: '' } : { title: 'Offline', sub: 'Reconnecting…' };
  return st.online ? { title: 'Refreshing', sub: '' } : { title: 'Offline', sub: 'Reconnecting. A new code shows as soon as you are back online.' };
}

type ViewState = 'loading' | 'live' | 'refreshing' | 'offline' | 'void';
const CHIP_TEXT: Record<ViewState, string> = { loading: 'Connecting', live: 'Live', refreshing: 'Refreshing', offline: 'Offline', void: 'Not valid' };

/** Which of the existing states the page is in, for styling only. */
function viewState(st: PassState, live: boolean): ViewState {
  if (st.notFound) return 'void';
  if (live) return 'live';
  if (!st.online) return 'offline';
  return st.pass ? 'refreshing' : 'loading';
}

function render(view: View, st: PassState): void {
  const live = isLive(st);
  const state = viewState(st, live);
  if (view.root.dataset.state !== state) view.root.dataset.state = state;
  view.root.classList.toggle('is-offline', !st.online);
  setText(view.chip, CHIP_TEXT[state]);
  if (st.pass) {
    setText(view.team, st.pass.teamName);
    renderPlates(view, st.pass.portions, st.pass.used);
    const left = Math.max(0, st.pass.portions - st.pass.used);
    setText(view.left, `${left} of ${st.pass.portions} left`);
    view.left.classList.toggle('none', left === 0);
    if (view.img.dataset.code !== st.pass.code) {
      view.img.dataset.code = st.pass.code;
      view.img.src = qrDataUrl(st.pass.code);
    }
  }
  renderCode(view.short, live && st.pass ? st.pass.shortCode : '');
  view.frame.classList.toggle('dead', !live);
  const cover = live ? { title: '', sub: '' } : coverText(st);
  setText(view.coverTitle, cover.title);
  setText(view.coverSub, cover.sub);
  renderTimer(view, st.pass ? st.pass.validUntil - serverNow(st) : 0, live);
  renderClock(view, st);
  view.status.classList.toggle('offline', !st.online);
  setText(view.status, st.online ? (live ? 'Code changes every 20 s' : '') : 'Offline, reconnecting');
}

type WakeLockSentinelLike = { release(): Promise<void>; addEventListener(type: 'release', cb: () => void): void };
let sentinel: WakeLockSentinelLike | null = null;

/** Keep the screen on while the pass is open. Ignored when the browser has no Wake Lock API. */
async function keepAwake(): Promise<void> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } }).wakeLock;
    if (!wl || sentinel) return;
    sentinel = await wl.request('screen');
    sentinel.addEventListener('release', () => {
      sentinel = null;
    });
  } catch {
    sentinel = null;
  }
}

/** Time until the next fetch: at the next window boundary, or after 15 s, whichever comes first. */
export function nextFetchDelay(msToBoundary: number): number {
  return Math.max(1000, Math.min(15_000, msToBoundary + 150));
}

export function mountPass(root: HTMLElement, source: PassSource): void {
  document.title = 'Lunch pass';
  const view = buildCardView(root);
  const st: PassState = { pass: null, serverAtFetch: 0, perfAtFetch: performance.now(), online: true, notFound: false };
  let timer: number | undefined;
  let failures = 0;
  let inFlight = false;

  const schedule = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(load, ms);
  };

  async function load(): Promise<void> {
    if (inFlight || st.notFound) return;
    inFlight = true;
    const t0 = performance.now();
    try {
      const pass = await fetchPass(source);
      const t1 = performance.now();
      st.pass = pass;
      st.serverAtFetch = pass.serverNow + (t1 - t0) / 2;
      st.perfAtFetch = t1;
      st.online = true;
      failures = 0;
      if (source.kind === 'token') savedPass.set(location.pathname);
      schedule(nextFetchDelay(pass.validUntil - serverNow(st)));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        st.notFound = true;
        if (source.kind === 'token') savedPass.forget(location.pathname);
      }
      else if (err instanceof ApiError && err.status === 401) location.assign('/lunch');
      else if (err instanceof ApiError && err.status === 429) schedule(Math.max(2, err.retryAfter + 1) * 1000);
      else {
        st.online = false;
        failures++;
        schedule(Math.min(10_000, 2000 + failures * 1500));
      }
    } finally {
      inFlight = false;
    }
  }

  window.setInterval(() => render(view, st), 200);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void keepAwake();
    schedule(0);
  });
  window.addEventListener('online', () => schedule(0));
  render(view, st);
  void keepAwake();
  void load();
}
