import { codesMatch, randomToken, sha256Hex, validateSession, type StoredSession } from './validate';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 8;

function allowOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  if (origin === 'https://joyzh1029.github.io') return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin;
  return null;
}

function json(request: Request, body: unknown, status = 200): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  const origin = allowOrigin(request);
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function preflight(request: Request): Response {
  const headers = new Headers({
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-max-age': '86400',
  });
  const origin = allowOrigin(request);
  if (origin) {
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
  }
  return new Response(null, { status: 204, headers });
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

async function readJson(request: Request): Promise<{ value?: unknown; error?: string }> {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > 200_000) return { error: 'too_large' };
  const text = await request.text();
  if (text.length > 200_000) return { error: 'too_large' };
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { error: 'json' };
  }
}

async function limited(env: Env, ip: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT fails, window_start FROM auth_attempts WHERE ip = ?').bind(ip).first<{ fails: number; window_start: number }>();
  if (!row) return false;
  if (Date.now() - row.window_start > WINDOW_MS) return false;
  return row.fails >= MAX_FAILS;
}

async function recordFail(env: Env, ip: string): Promise<void> {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT fails, window_start FROM auth_attempts WHERE ip = ?').bind(ip).first<{ fails: number; window_start: number }>();
  const fresh = !row || now - row.window_start > WINDOW_MS;
  const fails = fresh || !row ? 1 : row.fails + 1;
  const windowStart = fresh || !row ? now : row.window_start;
  await env.DB.prepare(
    `INSERT INTO auth_attempts (ip, fails, window_start) VALUES (?, ?, ?)
     ON CONFLICT(ip) DO UPDATE SET fails = excluded.fails, window_start = excluded.window_start`,
  ).bind(ip, fails, windowStart).run();
}

function bearer(request: Request): string | null {
  const header = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(header);
  return match ? match[1].toLowerCase() : null;
}

async function deviceId(request: Request, env: Env): Promise<string | null> {
  const token = bearer(request);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT id FROM devices WHERE token_hash = ?').bind(hash).first<{ id: string }>();
  if (!row) return null;
  await env.DB.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').bind(new Date().toISOString(), row.id).run();
  return row.id;
}

async function pair(request: Request, env: Env): Promise<Response> {
  if (!env.ACCESS_CODE) {
    console.error(JSON.stringify({ message: 'missing access code secret' }));
    return json(request, { error: 'unavailable' }, 503);
  }
  const ip = clientIp(request);
  if (await limited(env, ip)) return json(request, { error: 'slow' }, 429);
  const body = await readJson(request);
  const code = body.value && typeof body.value === 'object' ? (body.value as { code?: unknown }).code : null;
  if (body.error || typeof code !== 'string' || code.length > 200) {
    await recordFail(env, ip);
    return json(request, { error: 'unauthorized' }, 401);
  }
  const ok = await codesMatch(code, env.ACCESS_CODE);
  if (!ok) {
    await recordFail(env, ip);
    return json(request, { error: 'unauthorized' }, 401);
  }
  await env.DB.prepare('DELETE FROM auth_attempts WHERE ip = ?').bind(ip).run();
  const token = randomToken();
  const now = new Date().toISOString();
  await env.DB.prepare('INSERT INTO devices (id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)').bind(
    crypto.randomUUID(),
    await sha256Hex(token),
    now,
    now,
  ).run();
  return json(request, { token });
}

function toClient(row: Record<string, unknown>) {
  let wrongItems: unknown = [];
  try {
    wrongItems = JSON.parse(String(row.wrong_items || '[]'));
  } catch {
    wrongItems = [];
  }
  return {
    id: row.id,
    section: row.section,
    unitKey: row.unit_key,
    unitLabel: row.unit_label,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    seoulDate: row.seoul_date,
    durationSec: row.duration_sec,
    questionCount: row.question_count,
    correctCount: row.correct_count,
    accuracy: row.accuracy,
    wrongItems,
    kind: row.kind,
  };
}

async function listSessions(request: Request, env: Env): Promise<Response> {
  const device = await deviceId(request, env);
  if (!device) return json(request, { error: 'unauthorized' }, 401);
  const url = new URL(request.url);
  const since = url.searchParams.get('since') || '';
  const sinceId = url.searchParams.get('sinceId') || '';
  let limit = Number(url.searchParams.get('limit') || 100);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) limit = 100;
  const query = since
    ? env.DB.prepare(
      `SELECT * FROM sessions
       WHERE finished_at > ? OR (finished_at = ? AND id > ?)
       ORDER BY finished_at ASC, id ASC
       LIMIT ?`,
    ).bind(since, since, sinceId, limit)
    : env.DB.prepare('SELECT * FROM sessions ORDER BY finished_at ASC, id ASC LIMIT ?').bind(limit);
  const result = await query.all<Record<string, unknown>>();
  const rows = result.results || [];
  return json(request, { sessions: rows.map(toClient), hasMore: rows.length === limit });
}

async function saveSessions(request: Request, env: Env): Promise<Response> {
  const device = await deviceId(request, env);
  if (!device) return json(request, { error: 'unauthorized' }, 401);
  const body = await readJson(request);
  const sessions = body.value && typeof body.value === 'object' ? (body.value as { sessions?: unknown }).sessions : null;
  if (body.error || !Array.isArray(sessions) || sessions.length < 1 || sessions.length > 20) {
    return json(request, { error: 'bad_request' }, 400);
  }
  const valid: StoredSession[] = [];
  for (const raw of sessions) {
    const session = validateSession(raw);
    if (session) valid.push(session);
  }
  if (!valid.length) return json(request, { error: 'bad_request', saved: [] }, 400);
  const now = new Date().toISOString();
  const insert = env.DB.prepare(
    `INSERT INTO sessions (
      id, device_id, section, unit_key, unit_label, started_at, finished_at, seoul_date,
      duration_sec, question_count, correct_count, accuracy, wrong_items, kind, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING`,
  );
  await env.DB.batch(valid.map((session) => insert.bind(
    session.id,
    device,
    session.section,
    session.unitKey,
    session.unitLabel,
    session.startedAt,
    session.finishedAt,
    session.seoulDate,
    session.durationSec,
    session.questionCount,
    session.correctCount,
    session.accuracy,
    JSON.stringify(session.wrongItems),
    session.kind,
    now,
  )));
  return json(request, { saved: valid.map((session) => session.id) });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      let response: Response;
      if (request.method === 'OPTIONS') response = preflight(request);
      else if (url.pathname === '/v1/health' && request.method === 'GET') response = json(request, { ok: true });
      else if (url.pathname === '/v1/pair' && request.method === 'POST') response = await pair(request, env);
      else if (url.pathname === '/v1/sessions' && request.method === 'GET') response = await listSessions(request, env);
      else if (url.pathname === '/v1/sessions' && request.method === 'POST') response = await saveSessions(request, env);
      else response = json(request, { error: 'not_found' }, 404);
      console.log(JSON.stringify({ method: request.method, path: url.pathname, status: response.status }));
      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown';
      console.error(JSON.stringify({ message: 'unhandled error', error: message, path: url.pathname }));
      return json(request, { error: 'server' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
