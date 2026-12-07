// Small fetch helpers for the lunch pages. Never trusts the phone clock for anything.
export type PassPayload = {
  teamName: string;
  portions: number;
  used: number;
  code: string;
  shortCode: string;
  serverNow: number;
  validUntil: number;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public retryAfter = 0,
  ) {
    super(`HTTP ${status}`);
  }
}

async function getJson<T>(url: string, headers: Record<string, string> = {}, timeoutMs = 8000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, cache: 'no-store', signal: ctl.signal });
    if (!res.ok) throw new ApiError(res.status, Number(res.headers.get('retry-after') || 0));
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export type PassSource = { kind: 'token'; token: string } | { kind: 'me'; session: string };

export function fetchPass(source: PassSource): Promise<PassPayload> {
  if (source.kind === 'token') return getJson(`/api/lunch/pass/${encodeURIComponent(source.token)}`);
  return getJson('/api/lunch/me', { Authorization: `Bearer ${source.session}` });
}

export async function login(teamName: string, password: string): Promise<string> {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ teamName, password }),
  });
  if (!res.ok) throw new ApiError(res.status);
  return ((await res.json()) as { token: string }).token;
}

export type ScanReply = {
  ok: boolean;
  reason?: string;
  scanId?: number;
  teamName?: string;
  portions?: number;
  used?: number;
  left?: number;
  lastScanAt?: number | null;
  matches?: string[];
};

async function scannerCall<T>(pin: string, method: 'GET' | 'POST', url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, {
      method,
      headers: { 'x-scanner-token': pin, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: ctl.signal,
    });
    return { status: res.status, data: (await res.json()) as T };
  } finally {
    clearTimeout(timer);
  }
}

export const redeem = (pin: string, code: string, count: number, scanner: string) =>
  scannerCall<ScanReply>(pin, 'POST', '/api/lunch/redeem', { code, count, scanner });

export const redeemManual = (pin: string, body: { shortCode?: string; teamQuery?: string }, count: number, scanner: string) =>
  scannerCall<ScanReply>(pin, 'POST', '/api/lunch/redeem-manual', { ...body, count, scanner });

export const undoScan = (pin: string, scanId: number, scanner: string) =>
  scannerCall<ScanReply>(pin, 'POST', '/api/lunch/undo', { scanId, scanner });

export const searchTeams = (pin: string, q: string) =>
  scannerCall<{ ok: boolean; teams: Array<{ name: string; left: number }> }>(pin, 'GET', `/api/lunch/search?q=${encodeURIComponent(q)}`);
