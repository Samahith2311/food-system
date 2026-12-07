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

function teamRow(token: string, t: TeamRow, msg: HTMLElement): HTMLElement {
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

/** Small Lunch section for the admin page: totals, per-team list (4 portions each, fixed), CSV buttons. */
export function renderLunchAdmin(container: HTMLElement, token: string): void {
  const msg = el('div', { class: 'msg' });
  const body = el('div');
  const section = el('section', { class: 'lunch-admin' }, el('h2', {}, 'Lunch'), msg, body);
  clear(container);
  container.append(section);

  async function load(): Promise<void> {
    const res = await adminFetch(token, '/api/admin/lunch');
    if (res.status === 401) return void (msg.textContent = 'Wrong admin token');
    if (res.status === 503) return void (msg.textContent = 'Lunch is switched off: check LUNCH_SECRET and LUNCH_SCANNER_TOKEN in .env');
    if (!res.ok) return void (msg.textContent = 'Could not load lunch data');
    const data = (await res.json()) as Overview;
    const refresh = el('button', { type: 'button', onclick: () => void load() }, 'Refresh');
    const links = el('button', { type: 'button', onclick: () => downloadCsv(token, '/api/admin/lunch/links.csv', 'links.csv').catch(() => (msg.textContent = 'Download failed')) }, 'links.csv');
    const scans = el('button', { type: 'button', onclick: () => downloadCsv(token, '/api/admin/lunch/scans.csv', 'scans.csv').catch(() => (msg.textContent = 'Download failed')) }, 'scans.csv');
    const rows = el('tbody');
    for (const t of data.teams) rows.append(teamRow(token, t, msg));
    const head = el('tr', {}, ...['Team', 'Used', 'Last scan', 'Scans', ''].map((h) => el('th', {}, h)));
    clear(body);
    body.append(
      el('div', { class: 'totals' }, `Eaten ${data.totals.eaten} of ${data.totals.portions} portions · ${data.totals.teamsEaten} of ${data.totals.teams} teams have eaten`),
      el('div', { class: 'bar' }, refresh, links, scans),
      el('table', {}, el('thead', {}, head), rows),
      el('h2', {}, 'Recent scans'),
      recentTable(data.recent),
    );
  }
  void load();
}
