import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.VOCAB_API || 'http://127.0.0.1:8787';
const CODE = 'TEST-CODE-ONLY-2345';

function session(over = {}) {
  return {
    id: crypto.randomUUID(),
    section: 'LF',
    unitKey: 'LF/1',
    unitLabel: 'LF Day 1',
    startedAt: '2026-12-13T14:59:00.000Z',
    finishedAt: '2026-12-13T15:00:00.000Z',
    questionCount: 10,
    correctCount: 9,
    accuracy: 0,
    wrongItems: [{ id: 'LF1-1', word: 'pancake', ko: '팬케이크', section: 'LF', day: 1, misses: 1 }],
    kind: 'test',
    ...over,
  };
}

async function api(path, { method = 'GET', token, ip = '203.0.113.10', body, origin } = {}) {
  const headers = { 'cf-connecting-ip': ip };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (origin) headers.origin = origin;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, json, headers: res.headers };
}

async function pair(ip, code = CODE) {
  const res = await api('/v1/pair', { method: 'POST', ip, body: { code } });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.match(res.json.token, /^[a-f0-9]{64}$/);
  return res.json.token;
}

test('records sync between two devices and stay private', async () => {
  const health = await api('/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);

  const hidden = await api('/v1/sessions');
  assert.equal(hidden.status, 401);

  const wrong = await api('/v1/pair', { method: 'POST', ip: '203.0.113.20', body: { code: 'NOPE-NOPE-NOPE-NOPE' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.json.token, undefined);

  const tablet = await pair('203.0.113.21', 'test-code-only-2345');
  const phone = await pair('203.0.113.22');

  const scored = session();
  const listened = session({
    section: 'NS',
    unitKey: 'NS/2',
    unitLabel: 'NS Day 2',
    startedAt: '2026-12-13T01:00:00.000Z',
    finishedAt: '2026-12-13T01:03:00.000Z',
    questionCount: 0,
    correctCount: 0,
    accuracy: null,
    wrongItems: [],
    kind: 'listen',
  });
  const saved = await api('/v1/sessions', { method: 'POST', token: tablet, ip: '203.0.113.21', body: { sessions: [scored, listened] } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.saved, [scored.id, listened.id]);

  const again = await api('/v1/sessions', {
    method: 'POST',
    token: tablet,
    ip: '203.0.113.21',
    body: { sessions: [{ ...scored, correctCount: 1, accuracy: 10 }] },
  });
  assert.equal(again.status, 200);

  const seen = await api('/v1/sessions', { token: phone, ip: '203.0.113.22' });
  assert.equal(seen.status, 200);
  const rows = seen.json.sessions;
  assert.equal(rows.length, 2);
  const testRow = rows.find((row) => row.id === scored.id);
  const listenRow = rows.find((row) => row.id === listened.id);
  assert.equal(testRow.seoulDate, '2026-12-14');
  assert.equal(testRow.accuracy, 90);
  assert.equal(testRow.correctCount, 9);
  assert.equal(testRow.durationSec, 60);
  assert.equal(testRow.wrongItems[0].word, 'pancake');
  assert.equal(listenRow.kind, 'listen');
  assert.equal(listenRow.accuracy, null);
  assert.equal(listenRow.seoulDate, '2026-12-13');

  const bad = await api('/v1/sessions', {
    method: 'POST',
    token: tablet,
    ip: '203.0.113.21',
    body: { sessions: [{ ...session(), kind: 'test', questionCount: 0, correctCount: 0 }] },
  });
  assert.equal(bad.status, 400);

  const page = await api('/v1/sessions?limit=1', { token: phone, ip: '203.0.113.22' });
  assert.equal(page.json.sessions.length, 1);
  assert.equal(page.json.hasMore, true);
  const first = page.json.sessions[0];
  const rest = await api(`/v1/sessions?limit=10&since=${encodeURIComponent(first.finishedAt)}&sinceId=${first.id}`, { token: phone, ip: '203.0.113.22' });
  assert.equal(rest.json.sessions.length, 1);
  assert.notEqual(rest.json.sessions[0].id, first.id);

  const typed = session({
    kind: 'spell',
    unitLabel: 'LF Day 1 키보드',
    startedAt: '2026-12-13T16:00:00.000Z',
    finishedAt: '2026-12-13T16:03:00.000Z',
    questionCount: 8,
    correctCount: 6,
  });
  const typedSave = await api('/v1/sessions', { method: 'POST', token: tablet, ip: '203.0.113.21', body: { sessions: [typed] } });
  assert.equal(typedSave.status, 200);
  const typedSeen = await api('/v1/sessions', { token: phone, ip: '203.0.113.22' });
  const typedRow = typedSeen.json.sessions.find((row) => row.id === typed.id);
  assert.equal(typedRow.kind, 'spell');
  assert.equal(typedRow.accuracy, 75);
  assert.equal(typedRow.unitLabel, 'LF Day 1 키보드');

  const unknown = await api('/v1/sessions', {
    method: 'POST',
    token: tablet,
    ip: '203.0.113.21',
    body: { sessions: [{ ...session(), kind: 'nope' }] },
  });
  assert.equal(unknown.status, 400);

  const evil = await api('/v1/health', { origin: 'https://evil.example' });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const pages = await api('/v1/sessions', { token: phone, ip: '203.0.113.22', origin: 'https://joyzh1029.github.io' });
  assert.equal(pages.headers.get('access-control-allow-origin'), 'https://joyzh1029.github.io');

  const pre = await fetch(BASE + '/v1/sessions', { method: 'OPTIONS', headers: { origin: 'http://127.0.0.1:8080', 'access-control-request-method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'http://127.0.0.1:8080');

  const ip = '203.0.113.80';
  for (let i = 0; i < 8; i++) {
    const attempt = await api('/v1/pair', { method: 'POST', ip, body: { code: 'WRONG-CODE-XXXX-YYYY' } });
    assert.equal(attempt.status, 401);
  }
  const locked = await api('/v1/pair', { method: 'POST', ip, body: { code: CODE } });
  assert.equal(locked.status, 429);
  const other = await pair('203.0.113.81');
  assert.equal(other.length, 64);
});
