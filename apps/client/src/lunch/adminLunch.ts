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

/** Log timestamp with seconds, like a printed till roll. */
function fmtClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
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
    el('td', { 'data-label': 'Portions' }, portionCell(t.used, t.portions)),
    el('td', { 'data-label': 'Last scan' }, timeCell(t.lastScanAt)),
    el('td', { class: t.manualScans ? 'num manual' : 'num', 'data-label': 'Scans' }, t.manualScans ? `${t.scans} (${t.manualScans} manual)` : String(t.scans)),
    el('td', { class: 'actions' }, relink),
  );
}

/** Confirm dialog for "New link": showModal, Esc closes, focus goes back to the button that opened it. */
function buildRelinkDialog(token: string, say: Say, after: () => void): { node: HTMLDialogElement; open: OpenRelink } {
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
    if (res.ok) after();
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

const KIND_LABEL: Record<string, string> = { qr: 'QR', manual: 'Manual', undo: 'Undo', code: 'Code' };

/** Recent scans as a live log: manual = amber, failed = red with the reason, undo = grey. */
function logRow(r: RecentScan): HTMLElement {
  const tone = !r.ok ? 'is-fail' : r.kind === 'undo' ? 'is-undo' : r.kind === 'manual' ? 'is-manual' : 'is-ok';
  const result = !r.ok ? (r.reason ?? 'failed').replace(/_/g, ' ') : r.kind === 'undo' ? r.reason ?? 'undone' : 'ok';
  return el(
    'li',
    { class: `feed-item ${tone}` },
    el('time', { class: 'feed-time', datetime: new Date(r.at).toISOString(), title: new Date(r.at).toLocaleString() }, fmtClock(r.at)),
    el('span', { class: 'feed-kind' }, KIND_LABEL[r.kind] ?? r.kind),
    el('span', { class: 'feed-team' }, r.teamName ?? 'Unknown team'),
    el('span', { class: 'feed-meta' }, `${r.count} ${r.count === 1 ? 'portion' : 'portions'} · ${r.scanner}`),
    el('span', { class: 'feed-result' }, result),
  );
}

type Filter = 'all' | 'none' | 'part' | 'full';
const FILTERS: Array<{ key: Filter; label: string; test: (t: TeamRow) => boolean }> = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'none', label: 'Not served', test: (t) => t.used === 0 },
  { key: 'part', label: 'Partly', test: (t) => t.used > 0 && t.used < t.portions },
  { key: 'full', label: 'All 4 used', test: (t) => t.used >= t.portions },
];

const REFRESH_MS = 10_000;

type Tone = 'info' | 'ok' | 'error';
type Say = (text: string, tone?: Tone) => void;

/** Headline figures for glancing during lunch. Built once, updated in place on every refresh. */
function buildHeadline(): { node: HTMLElement; update(totals: Overview['totals']): void } {
  const served = el('span', { class: 'hl-n' }, '0');
  const of = el('span', { class: 'hl-of' }, 'of 0 portions served');
  const pct = el('span', { class: 'hl-pct mono' }, '0%');
  const fill = el('div', { class: 'hl-fill' });
  const teamsServed = el('span', { class: 'fig-n' }, '0');
  const teamsOf = el('span', { class: 'fig-of' }, 'of 0');
  const notServed = el('span', { class: 'fig-n' }, '0');
  const node = el(
    'section',
    { class: 'headline', 'aria-label': 'Totals' },
    el(
      'div',
      { class: 'hl-main' },
      el('div', { class: 'hl-figure' }, served, of, pct),
      el('div', { class: 'hl-bar', 'aria-hidden': 'true' }, fill),
    ),
    el('div', { class: 'fig' }, el('span', { class: 'fig-label' }, 'Teams served'), el('div', { class: 'fig-value' }, teamsServed, teamsOf)),
    el('div', { class: 'fig' }, el('span', { class: 'fig-label' }, 'Not served yet'), el('div', { class: 'fig-value' }, notServed, el('span', { class: 'fig-of' }, 'teams'))),
  );
  const update = (t: Overview['totals']) => {
    const frac = t.portions > 0 ? Math.min(1, t.eaten / t.portions) : 0;
    served.textContent = String(t.eaten);
    of.textContent = `of ${t.portions} portions served`;
    pct.textContent = `${Math.round(frac * 100)}%`;
    fill.style.transform = `scaleX(${frac})`;
    teamsServed.textContent = String(t.teamsEaten);
    teamsOf.textContent = `of ${t.teams}`;
    notServed.textContent = String(Math.max(0, t.teams - t.teamsEaten));
  };
  return { node, update };
}

/** Lunch dashboard for the admin page: headline totals, teams (4 portions each, fixed), live log, CSV buttons. */
export type DeskSession = { who: string; onSignOut: () => void };

/** Lunch dashboard. Stops its timers and listeners on sign out or when it leaves the page. */
export function renderLunchAdmin(container: HTMLElement, token: string, session: DeskSession): void {
  const msg = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  // Errors stay until something replaces them; other messages clear themselves after 6 s.
  let toastTimer: number | undefined;
  const say: Say = (text, tone = 'info') => {
    window.clearTimeout(toastTimer);
    msg.textContent = text;
    msg.dataset.tone = tone;
    if (tone !== 'error') toastTimer = window.setTimeout(() => (msg.textContent = ''), 6000);
  };
  const dialog = buildRelinkDialog(token, (text, tone) => say(text, tone), () => void load());
  const refresh = el('button', { class: 'btn-sm', type: 'button', onclick: () => void load() }, 'Refresh');
  // On phones the word "Download" is dropped (CSS) so both buttons fit side by side; the accessible name keeps it.
  const csvButton = (file: string) =>
    el(
      'button',
      { class: 'btn-sm', type: 'button', 'aria-label': `Download ${file}`, onclick: () => downloadCsv(token, `/api/admin/lunch/${file}`, file).catch(() => say('Download failed', 'error')) },
      el('span', { class: 'wide-only' }, 'Download '),
      file,
    );
  const links = csvButton('links.csv');
  const scans = csvButton('scans.csv');
  const headline = buildHeadline();
  const signOut = el('button', { class: 'btn-sm', type: 'button' }, 'Sign out');
  signOut.addEventListener('click', () => {
    stop();
    session.onSignOut();
  });
  const liveText = el('span', {}, 'Loading');
  const live = el('div', { class: 'desk-live', 'data-state': 'loading' }, el('span', { class: 'live-dot', 'aria-hidden': 'true' }), liveText);

  // Search and filter work on the teams already loaded; nothing extra is fetched.
  let teams: TeamRow[] = [];
  let filter: Filter = 'all';
  const search = el('input', { class: 'input admin-search', type: 'search', placeholder: 'Search teams', 'aria-label': 'Search teams', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const chips = FILTERS.map((f) => {
    const n = el('span', { class: 'chip-n' }, '0');
    const button = el('button', { class: 'chip', type: 'button', 'aria-pressed': String(f.key === filter), onclick: () => ((filter = f.key), renderTeams()) }, f.label, n);
    return { f, n, button };
  });
  const rows = el('tbody');
  const head = el('tr', {}, ...['Team', 'Portions', 'Last scan', 'Scans', ''].map((h) => el('th', { scope: 'col' }, h)));
  const table = el('div', { class: 'table-wrap' }, el('table', { class: 'teams' }, el('thead', {}, head), rows));
  const empty = el('p', { class: 'empty' });
  search.addEventListener('input', () => renderTeams());
  const feed = el('ol', { class: 'feed' });
  const feedEmpty = el('p', { class: 'empty' });

  // Phones show one list at a time (Teams or Live log) behind a sticky switch; wider screens show both, so the switch is hidden there.
  let view: 'teams' | 'log' = 'teams';
  const teamsTabN = el('span', { class: 'chip-n' }, '0');
  const teamsTab = el('button', { class: 'tab', type: 'button', 'aria-pressed': 'true', 'aria-controls': 'teams-block' }, 'Teams', teamsTabN);
  const logTab = el('button', { class: 'tab', type: 'button', 'aria-pressed': 'false', 'aria-controls': 'log-block' }, 'Live log', el('span', { class: 'new-dot', 'aria-hidden': 'true' }));
  const tabs = el('div', { class: 'desk-tabs', role: 'group', 'aria-label': 'Show' }, teamsTab, logTab);
  const setView = (v: 'teams' | 'log') => {
    view = v;
    section.dataset.view = v;
    teamsTab.setAttribute('aria-pressed', String(v === 'teams'));
    logTab.setAttribute('aria-pressed', String(v === 'log'));
    if (v === 'log') logTab.classList.remove('has-new');
    if (window.scrollY > tabs.offsetTop) window.scrollTo({ top: tabs.offsetTop });
  };
  teamsTab.addEventListener('click', () => setView('teams'));
  logTab.addEventListener('click', () => setView('log'));

  const section = el(
    'section',
    { class: 'desk', 'data-view': 'teams' },
    el(
      'header',
      { class: 'desk-head' },
      el('div', { class: 'desk-title' }, el('span', { class: 'micro' }, 'MOTHER · Admin'), el('h2', {}, 'Lunch desk')),
      el('div', { class: 'toolbar' }, live, refresh, links, scans),
      el('div', { class: 'desk-who' }, el('span', { class: 'who' }, session.who), signOut),
    ),
    headline.node,
    tabs,
    el(
      'div',
      { class: 'desk-grid' },
      el(
        'section',
        { class: 'teams-block', id: 'teams-block', 'aria-labelledby': 'teams-title' },
        el('h3', { id: 'teams-title' }, 'Teams'),
        el('div', { class: 'filters' }, search, el('div', { class: 'chips', role: 'group', 'aria-label': 'Filter teams' }, ...chips.map((c) => c.button))),
        table,
        empty,
      ),
      el('section', { class: 'log-block', id: 'log-block', 'aria-labelledby': 'log-title' }, el('h3', { id: 'log-title' }, 'Live log'), feed, feedEmpty),
    ),
    msg,
    dialog.node,
  );
  clear(container);
  container.append(section);

  function renderTeams(): void {
    const q = search.value.trim().toLowerCase();
    const test = FILTERS.find((f) => f.key === filter)?.test ?? (() => true);
    for (const c of chips) {
      c.n.textContent = String(teams.filter(c.f.test).length);
      c.button.setAttribute('aria-pressed', String(c.f.key === filter));
    }
    teamsTabN.textContent = String(teams.length);
    const shown = teams.filter((t) => test(t) && t.teamName.toLowerCase().includes(q));
    clear(rows);
    for (const t of shown) rows.append(teamRow(t, dialog.open));
    table.hidden = !shown.length;
    empty.textContent = shown.length ? '' : teams.length ? 'No teams match this search and filter' : 'No teams yet';
  }

  // Rows that were not in the previous refresh get a brief highlight (none on the first load).
  let seen: Set<number> | null = null;
  function renderFeed(recent: RecentScan[]): void {
    const before = seen;
    seen = new Set(recent.map((r) => r.id));
    clear(feed);
    for (const r of recent) {
      const row = logRow(r);
      if (before && !before.has(r.id)) {
        if (view !== 'log') logTab.classList.add('has-new');
        row.classList.add('is-new');
        window.setTimeout(() => row.classList.remove('is-new'), 4000);
      }
      feed.append(row);
    }
    feed.hidden = !recent.length;
    feedEmpty.textContent = recent.length ? '' : 'No scans yet. They show up here as volunteers scan passes.';
  }

  // Live refresh: every 10 s while this tab is visible, paused while hidden, at once when it comes back.
  let lastOk = 0;
  let inFlight = false;
  let auto = true;
  let loadError = false;
  const fail = (text: string) => {
    loadError = true;
    live.dataset.state = 'error';
    say(text, 'error');
  };

  async function load(): Promise<void> {
    if (inFlight) return;
    inFlight = true;
    try {
      let res: Response;
      try {
        res = await adminFetch(token, '/api/admin/lunch');
      } catch {
        return fail('Cannot reach the server');
      }
      if (res.status === 401) {
        auto = false;
        return fail('Wrong admin token');
      }
      if (res.status === 503) return fail('Lunch is switched off: check LUNCH_SECRET and LUNCH_SCANNER_TOKEN in .env');
      if (!res.ok) return fail('Could not load lunch data');
      const data = (await res.json()) as Overview;
      headline.update(data.totals);
      teams = data.teams;
      renderTeams();
      renderFeed(data.recent);
      lastOk = performance.now();
      live.dataset.state = 'ok';
      if (loadError) {
        loadError = false;
        say('');
      }
    } finally {
      inFlight = false;
      renderLive();
    }
  }

  function renderLive(): void {
    if (!lastOk) {
      liveText.textContent = live.dataset.state === 'error' ? 'Not loaded' : 'Loading';
      return;
    }
    const s = Math.round((performance.now() - lastOk) / 1000);
    liveText.textContent = s < 2 ? 'Updated just now' : s < 60 ? `Updated ${s} s ago` : `Updated ${Math.floor(s / 60)} min ago`;
  }

  const events = new AbortController();
  let ticks = 0;
  const stop = () => {
    window.clearInterval(clock);
    window.clearInterval(poll);
    window.clearTimeout(toastTimer);
    events.abort();
  };
  const clock = window.setInterval(() => {
    if (!section.isConnected) return stop();
    renderLive();
    if (++ticks % 15 === 0) for (const t of container.querySelectorAll<HTMLElement>('time[data-at]')) t.textContent = relTime(Number(t.dataset.at));
  }, 1000);
  const poll = window.setInterval(() => {
    if (auto && document.visibilityState === 'visible') void load();
  }, REFRESH_MS);
  document.addEventListener(
    'visibilitychange',
    () => {
      if (auto && document.visibilityState === 'visible') void load();
    },
    { signal: events.signal },
  );
  void load();
}
