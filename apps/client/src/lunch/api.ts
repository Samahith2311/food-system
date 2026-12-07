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
