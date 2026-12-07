import './lunch.css';
import './scanner.css';
import { redeem, redeemManual, searchTeams, undoScan, type ScanReply } from './api';
import { CameraProblem, cameraProblemText, startCamera } from './camera';
import { clear, el } from '../ui/dom';

const RESULT_MS = 1500;
const REPEAT_IGNORE_MS = 3000;
const MAX_STEP = 20;

type Session = { pin: string; scanner: string };

function timeOf(ms: number | null | undefined): string {
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Text for the red full-screen result. */
export function reasonText(r: ScanReply): { title: string; sub: string } {
  switch (r.reason) {
    case 'expired':
      return { title: 'Code expired', sub: 'Ask them to show the live pass' };
    case 'no_portions_left':
      return {
        title: r.teamName || 'Used up',
        sub: r.left && r.left > 0 ? `Only ${r.left} left` : `Used up${r.lastScanAt ? ` · last ${timeOf(r.lastScanAt)}` : ''}`,
      };
    case 'bad_code':
      return { title: 'Bad code', sub: 'Not a valid pass' };
    case 'no_team':
      return { title: 'No such team', sub: 'Check the name' };
    case 'ambiguous':
      return { title: 'Several teams match', sub: 'Pick one from the list' };
    case 'bad_pin':
      return { title: 'Wrong PIN', sub: 'Reload and enter the PIN again' };
    default:
      return { title: 'Not accepted', sub: r.reason || 'Try again' };
  }
}

type ResultView = { show(kind: 'ok' | 'bad' | 'info', big: string, sub: string, small?: string): Promise<void> };

/** Full-screen colour result for 1.5 seconds. */
function buildResult(): { node: HTMLElement; api: ResultView } {
  const big = el('div', { class: 'big' });
  const sub = el('div', { class: 'sub' });
  const small = el('div', { class: 'small' });
  const node = el('div', { class: 'result' }, big, sub, small);
  const api: ResultView = {
    show(kind, b, s, sm = '') {
      node.className = `result show ${kind === 'ok' ? '' : kind}`.trim();
      big.textContent = b;
      sub.textContent = s;
      small.textContent = sm;
      if (kind === 'ok') navigator.vibrate?.(80);
      else navigator.vibrate?.([120, 60, 120]);
      return new Promise((resolve) =>
        setTimeout(() => {
          node.className = 'result';
          resolve();
        }, RESULT_MS),
      );
    },
  };
  return { node, api };
}

function buildStepper(): { node: HTMLElement; get(): number; reset(): void } {
  let n = 1;
  const num = el('div', { class: 'n' }, '1');
  const set = (v: number) => {
    n = Math.max(1, Math.min(MAX_STEP, v));
    num.textContent = String(n);
  };
  const minus = el('button', { type: 'button', 'aria-label': 'Fewer portions', onclick: () => set(n - 1) }, '-');
  const plus = el('button', { type: 'button', 'aria-label': 'More portions', onclick: () => set(n + 1) }, '+');
  const node = el('div', { class: 'stepper' }, minus, el('div', {}, num, el('div', { class: 'cap' }, 'portions')), plus);
  return { node, get: () => n, reset: () => set(1) };
}

/** Camera preview with the reticle. A blocked or missing camera shows a clear message instead. */
function buildCameraPanel(onRaw: (text: string) => void): { node: HTMLElement; stop(): void } {
  const video = el('video', { playsinline: true, muted: true, autoplay: true });
  const note = el('div', { class: 'cam-note' }, 'Starting camera');
  const viewport = el('div', { class: 'viewport' }, video, el('div', { class: 'reticle' }), note);
  let stopper: { stop(): void } | null = null;
  startCamera(video, onRaw)
    .then((s) => {
      stopper = s;
      note.remove();
    })
    .catch((err) => {
      const kind = err instanceof CameraProblem ? err.kind : 'failed';
      note.textContent = cameraProblemText(kind);
      video.remove();
      viewport.querySelector('.reticle')?.remove();
    });
  return { node: viewport, stop: () => stopper?.stop() };
}
