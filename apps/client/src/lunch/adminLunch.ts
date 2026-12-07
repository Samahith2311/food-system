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

/** "just now", "3 min ago", "2 h ago". Display only, from this computer's clock. */
function relTime(ms: number, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - ms) / 1000));
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : fmtTime(ms);
}

/** Relative time with the exact time in the title; refreshed by the ticker in renderLunchAdmin. */
function timeCell(ms: number | null): HTMLElement {
  if (!ms) return el('span', { class: 'none' }, 'Not yet');
  return el('time', { datetime: new Date(ms).toISOString(), title: new Date(ms).toLocaleString(), 'data-at': String(ms) }, relTime(ms));
}

/** Four segments plus "2 / 4". Portions are fixed per team; this only shows them. */
function portionCell(used: number, portions: number): HTMLElement {
  const segs = el('span', { class: 'segs', 'aria-hidden': 'true' });
  for (let i = 0; i < portions; i++) segs.append(el('span', { class: i < used ? 'seg on' : 'seg' }));
  return el('span', { class: used >= portions ? 'portion-cell full' : 'portion-cell' }, segs, el('span', { class: 'mono' }, `${used} / ${portions}`));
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

type OpenRelink = (team: TeamRow, opener: HTMLElement) => void;

function teamRow(t: TeamRow, openRelink: OpenRelink): HTMLElement {
  const relink = el('button', { class: 'btn-sm relink', type: 'button' }, 'New link');
  relink.addEventListener('click', () => openRelink(t, relink));
  return el(
    'tr',
    {},
    el('td', { class: 'team-cell', 'data-label': 'Team' }, t.teamName),
    el('td', { 'data-label': 'Used' }, portionCell(t.used, t.portions)),
    el('td', { 'data-label': 'Last scan' }, timeCell(t.lastScanAt)),
    el('td', { class: t.manualScans ? 'num manual' : 'num', 'data-label': 'Scans' }, t.manualScans ? `${t.scans} (${t.manualScans} manual)` : String(t.scans)),
    el('td', { class: 'actions' }, relink),
  );
}

/** Confirm dialog for "New link": showModal, Esc closes, focus goes back to the button that opened it. */
function buildRelinkDialog(token: string, say: Say): { node: HTMLDialogElement; open: OpenRelink } {
  const title = el('h3', { id: 'relink-title' });
  const cancel = el('button', { class: 'btn secondary', type: 'button' }, 'Cancel');
  const confirm = el('button', { class: 'btn danger', type: 'submit', value: 'confirm' }, 'Make new link');
  const form = el(
    'form',
    { method: 'dialog' },
    title,
    el('p', {}, 'The old link stops working straight away. Download links.csv again and send the team the new link.'),
    el('div', { class: 'dialog-actions' }, cancel, confirm),
  );
  const node = el('dialog', { class: 'relink-dialog', 'aria-labelledby': 'relink-title' }, form);
  let current: { team: TeamRow; opener: HTMLElement } | null = null;
  cancel.addEventListener('click', () => node.close('cancel'));
  node.addEventListener('close', async () => {
    const c = current;
    current = null;
    if (!c) return;
    c.opener.focus();
    if (node.returnValue !== 'confirm') return;
    const res = await adminFetch(token, `/api/admin/lunch/${encodeURIComponent(c.team.teamKey)}/relink`, { method: 'POST', body: '{}' });
    say(res.ok ? `${c.team.teamName}: new link made, download links.csv again` : 'Could not relink', res.ok ? 'ok' : 'error');
  });
  const open: OpenRelink = (team, opener) => {
    current = { team, opener };
    title.textContent = `Make a new link for ${team.teamName}?`;
    node.returnValue = '';
    node.showModal();
    cancel.focus();
  };
  return { node, open };
}

/** Recent scans as a feed: manual = amber, failed = red with the reason, undo = grey. */
function recentFeed(rows: RecentScan[]): HTMLElement {
  if (!rows.length) return el('p', { class: 'empty' }, 'No scans yet. They show up here as volunteers scan passes.');
  const list = el('ol', { class: 'feed' });
  for (const r of rows) {
    const tone = !r.ok ? 'is-fail' : r.kind === 'undo' ? 'is-undo' : r.kind === 'manual' ? 'is-manual' : 'is-ok';
    const result = !r.ok ? (r.reason ?? 'failed').replace(/_/g, ' ') : r.kind === 'undo' ? r.reason ?? 'undone' : 'ok';
    list.append(
      el(
        'li',
        { class: `feed-item ${tone}` },
        timeCell(r.at),
        el('span', { class: 'feed-kind' }, r.kind),
        el('span', { class: 'feed-team' }, r.teamName ?? 'Unknown team'),
        el('span', { class: 'feed-meta' }, `${r.count} ${r.count === 1 ? 'portion' : 'portions'} · ${r.scanner}`),
        el('span', { class: 'feed-result' }, result),
      ),
    );
  }
  return list;
}

type Filter = 'all' | 'none' | 'part' | 'full';
const FILTERS: Array<{ key: Filter; label: string; test: (t: TeamRow) => boolean }> = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'none', label: 'Not eaten', test: (t) => t.used === 0 },
  { key: 'part', label: 'Partly', test: (t) => t.used > 0 && t.used < t.portions },
  { key: 'full', label: 'All 4 used', test: (t) => t.used >= t.portions },
];

type Tone = 'info' | 'ok' | 'error';
type Say = (text: string, tone?: Tone) => void;

/** Stat card: big number, "of total", and a meter (the bar is scaled with transform). */
function statCard(label: string, value: number, total: number): HTMLElement {
  const frac = total > 0 ? Math.min(1, value / total) : 0;
  return el(
    'div',
    { class: 'stat' },
    el('span', { class: 'micro' }, label),
    el('div', { class: 'stat-value' }, el('span', { class: 'stat-n' }, String(value)), el('span', { class: 'stat-of' }, `of ${total}`)),
    el('div', { class: 'meter', 'aria-hidden': 'true' }, el('div', { class: 'meter-fill', style: `transform: scaleX(${frac})` })),
    el('span', { class: 'stat-pct' }, `${Math.round(frac * 100)}%`),
  );
}

/** Small Lunch section for the admin page: totals, per-team list (4 portions each, fixed), CSV buttons. */
export function renderLunchAdmin(container: HTMLElement, token: string): void {
  const msg = el('div', { class: 'status-area', role: 'status', 'aria-live': 'polite' });
  const say: Say = (text, tone = 'info') => {
    msg.textContent = text;
    msg.dataset.tone = tone;
  };
  const dialog = buildRelinkDialog(token, (text, tone) => say(text, tone));
  const tools = el('div', { class: 'toolbar' });
  const body = el('div', { class: 'admin-body' });
  const section = el(
    'section',
    { class: 'lunch-admin' },
    el('header', { class: 'admin-head' }, el('div', {}, el('span', { class: 'micro' }, 'Admin'), el('h2', {}, 'Lunch')), tools),
    msg,
    body,
    dialog.node,
  );
  clear(container);
  container.append(section);

  // Search and filter work on the teams already loaded; nothing extra is fetched.
  let teams: TeamRow[] = [];
  let filter: Filter = 'all';
  const search = el('input', { class: 'input admin-search', type: 'search', placeholder: 'Search teams', 'aria-label': 'Search teams', autocomplete: 'off', spellcheck: 'false' });
  const chips = FILTERS.map((f) => {
    const n = el('span', { class: 'chip-n' }, '0');
    const button = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(f.key === filter), onclick: () => ((filter = f.key), renderTeams()) }, f.label, n);
    return { f, n, button };
  });
  const rows = el('tbody');
  const head = el('tr', {}, ...['Team', 'Used', 'Last scan', 'Scans', ''].map((h) => el('th', { scope: 'col' }, h)));
  const table = el('div', { class: 'table-wrap' }, el('table', { class: 'teams' }, el('thead', {}, head), rows));
  const empty = el('p', { class: 'empty' });
  const teamsBlock = el(
    'div',
    { class: 'teams-block' },
    el('h3', {}, 'Teams'),
    el('div', { class: 'filters' }, search, el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter teams' }, ...chips.map((c) => c.button))),
    table,
    empty,
  );
  search.addEventListener('input', () => renderTeams());

  function renderTeams(): void {
    const q = search.value.trim().toLowerCase();
    const test = FILTERS.find((f) => f.key === filter)?.test ?? (() => true);
    for (const c of chips) {
      c.n.textContent = String(teams.filter(c.f.test).length);
      c.button.setAttribute('aria-pressed', String(c.f.key === filter));
    }
    const shown = teams.filter((t) => test(t) && t.teamName.toLowerCase().includes(q));
    clear(rows);
    for (const t of shown) rows.append(teamRow(t, dialog.open));
    empty.textContent = shown.length ? '' : 'No teams match this search and filter.';
  }

  async function load(): Promise<void> {
    const res = await adminFetch(token, '/api/admin/lunch');
    if (res.status === 401) return say('Wrong admin token', 'error');
    if (res.status === 503) return say('Lunch is switched off: check LUNCH_SECRET and LUNCH_SCANNER_TOKEN in .env', 'error');
    if (!res.ok) return say('Could not load lunch data', 'error');
    const data = (await res.json()) as Overview;
    const refresh = el('button', { class: 'btn-sm', type: 'button', onclick: () => void load() }, 'Refresh');
    const links = el('button', { class: 'btn-sm', type: 'button', onclick: () => downloadCsv(token, '/api/admin/lunch/links.csv', 'links.csv').catch(() => say('Download failed', 'error')) }, 'links.csv');
    const scans = el('button', { class: 'btn-sm', type: 'button', onclick: () => downloadCsv(token, '/api/admin/lunch/scans.csv', 'scans.csv').catch(() => say('Download failed', 'error')) }, 'scans.csv');
    clear(tools);
    tools.append(refresh, links, scans);
    teams = data.teams;
    renderTeams();
    clear(body);
    body.append(
      el('div', { class: 'stats' }, statCard('Portions eaten', data.totals.eaten, data.totals.portions), statCard('Teams that have eaten', data.totals.teamsEaten, data.totals.teams)),
      teamsBlock,
      el('h3', {}, 'Recent scans'),
      recentFeed(data.recent),
    );
  }
  const ticker = window.setInterval(() => {
    if (!container.isConnected) return window.clearInterval(ticker);
    for (const t of container.querySelectorAll<HTMLElement>('time[data-at]')) t.textContent = relTime(Number(t.dataset.at));
  }, 30_000);
  void load();
}
