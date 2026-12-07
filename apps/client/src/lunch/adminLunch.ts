import './lunch.css';
import './adminLunch.css';
import { clear, el } from '../ui/dom';

type TeamRow = {
  teamKey: string;
  teamName: string;
  leaderEmail: string;
  used: number;
  portions: number;
  lastScanAt: number | null;
  scans: number;
  manualScans: number;
};

type RecentScan = {
  id: number;
  at: number;
  teamName: string | null;
  kind: string;
  count: number;
  scanner: string;
  ok: number;
  reason: string | null;
};

type Overview = {
  defaultPortions: number;
  totals: { eaten: number; portions: number; teamsEaten: number; teams: number };
  teams: TeamRow[];
  recent: RecentScan[];
};

async function adminFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, cache: 'no-store' });
}

function fmtTime(ms: number | null): string {
  return ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-';
}

async function downloadCsv(token: string, path: string, filename: string): Promise<void> {
  const res = await adminFetch(token, path);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function teamRow(token: string, t: TeamRow, msg: HTMLElement, reload: () => void): HTMLElement {
  const input = el('input', { type: 'number', min: '0', max: '50', value: String(t.portions) });
  const save = el('button', { type: 'button' }, 'Set');
  save.addEventListener('click', async () => {
    const res = await adminFetch(token, `/api/admin/lunch/${encodeURIComponent(t.teamKey)}`, { method: 'PUT', body: JSON.stringify({ portions: Number(input.value) }) });
    msg.textContent = res.ok ? `${t.teamName}: portions set to ${input.value}` : res.status === 409 ? 'Portions cannot be below what was already eaten' : 'Could not save';
    if (res.ok) reload();
  });
  const relink = el('button', { type: 'button' }, 'New link');
  relink.addEventListener('click', async () => {
    if (!window.confirm(`Make a new link for ${t.teamName}? The old link stops working.`)) return;
    const res = await adminFetch(token, `/api/admin/lunch/${encodeURIComponent(t.teamKey)}/relink`, { method: 'POST', body: '{}' });
    msg.textContent = res.ok ? `${t.teamName}: new link made, download links.csv again` : 'Could not relink';
  });
  return el(
    'tr',
    {},
    el('td', {}, t.teamName),
    el('td', {}, `${t.used} / ${t.portions}`),
    el('td', {}, fmtTime(t.lastScanAt)),
    el('td', { class: t.manualScans ? 'manual' : '' }, t.manualScans ? `${t.scans} (${t.manualScans} manual)` : String(t.scans)),
    el('td', {}, input, ' ', save),
    el('td', {}, relink),
  );
}

function recentTable(rows: RecentScan[]): HTMLElement {
  const body = el('tbody');
  for (const r of rows) {
    const cls = !r.ok ? 'fail' : r.kind === 'manual' ? 'manual' : '';
    body.append(
      el(
        'tr',
        { class: cls },
        el('td', {}, fmtTime(r.at)),
        el('td', {}, r.teamName ?? '-'),
        el('td', {}, r.kind),
        el('td', {}, String(r.count)),
        el('td', {}, r.scanner),
        el('td', {}, r.ok ? 'ok' : r.reason ?? 'failed'),
      ),
    );
  }
  const head = el('tr', {}, ...['Time', 'Team', 'Kind', 'Count', 'Scanner', 'Result'].map((h) => el('th', {}, h)));
  return el('table', {}, el('thead', {}, head), body);
}
