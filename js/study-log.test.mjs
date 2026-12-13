import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('./study-log.js', import.meta.url), 'utf8');
const context = { console, crypto, URL, Intl, Map, Set, Date, JSON, Object, Array, String, Math };
vm.createContext(context);
vm.runInContext(code, context);
const { StudyLog } = context;

function memoryStorage() {
  const bag = new Map();
  return {
    getItem: (k) => (bag.has(k) ? bag.get(k) : null),
    setItem: (k, v) => bag.set(k, String(v))
  };
}

const curriculum = [
  { section: 'LF', title: 'LF', ko: '단어 외우기', zh: '背单词', unit: 'Day', days: [1, 2, 3] },
  { section: 'FW', title: 'FW', ko: '읽고 뜻 알기', zh: '认读', unit: 'Page', days: [1] }
];

test('Seoul date rolls at midnight KST', () => {
  assert.equal(StudyLog.seoulDate(Date.parse('2026-12-13T14:59:59.000Z')), '2026-12-13');
  assert.equal(StudyLog.seoulDate(Date.parse('2026-12-13T15:00:00.000Z')), '2026-12-14');
  const parts = StudyLog.seoulParts(Date.parse('2026-12-13T15:05:00.000Z'));
  assert.equal(parts.hour, '00');
  assert.equal(parts.minute, '05');
});

test('week starts Monday in Asia/Seoul', () => {
  const sunday = Date.parse('2026-12-13T02:00:00.000Z');
  assert.equal(StudyLog.seoulDate(sunday), '2026-12-13');
  const sundayWeek = StudyLog.weekRange(sunday);
  assert.equal(sundayWeek.start, '2026-12-07');
  assert.equal(sundayWeek.end, '2026-12-13');
  const monday = Date.parse('2026-12-06T15:30:00.000Z');
  assert.equal(StudyLog.seoulDate(monday), '2026-12-07');
  const mondayWeek = StudyLog.weekRange(monday);
  assert.equal(mondayWeek.start, '2026-12-07');
  assert.equal(mondayWeek.end, '2026-12-13');
});

test('buildSession stores Seoul time, accuracy, and caps duration', () => {
  const session = StudyLog.buildSession({
    id: '11111111-1111-4111-8111-111111111111',
    section: 'LF',
    unitKey: 'LF/1',
    unitLabel: 'LF Day 1',
    startedAt: '2026-12-13T01:00:00.000Z',
    finishedAt: '2026-12-13T04:00:00.000Z',
    questionCount: 10,
    correctCount: 7,
    kind: 'test',
    wrongItems: [{ id: 'LF1-1', word: 'pancake', ko: '팬케이크', section: 'LF', day: 1, misses: 2 }]
  });
  assert.equal(session.seoulDate, '2026-12-13');
  assert.equal(session.accuracy, 70);
  assert.equal(session.durationSec, 7200);
  assert.equal(session.synced, false);
  assert.equal(session.wrongItems[0].word, 'pancake');
});

test('keyboard spelling sessions keep their own kind', () => {
  const session = StudyLog.buildSession({
    section: 'LF', unitKey: 'LF/1', unitLabel: 'LF Day 1 키보드',
    startedAt: '2026-12-13T01:00:00.000Z', finishedAt: '2026-12-13T01:02:00.000Z',
    questionCount: 8, correctCount: 6, kind: 'spell', wrongItems: []
  });
  assert.equal(session.kind, 'spell');
  assert.equal(session.accuracy, 75);
});

test('listen sessions have no accuracy', () => {
  const session = StudyLog.buildSession({
    section: 'NS',
    unitKey: 'NS/2',
    unitLabel: 'NS Day 2',
    startedAt: '2026-12-13T01:00:00.000Z',
    finishedAt: '2026-12-13T01:03:00.000Z',
    questionCount: 0,
    correctCount: 0,
    kind: 'listen',
    wrongItems: []
  });
  assert.equal(session.kind, 'listen');
  assert.equal(session.accuracy, null);
  assert.equal(session.durationSec, 180);
});

test('merge keeps unsynced local rows and remote copies', () => {
  const local = [StudyLog.buildSession({
    id: '11111111-1111-4111-8111-111111111111',
    section: 'LF', unitKey: 'LF/1', unitLabel: 'LF Day 1',
    startedAt: '2026-12-13T01:00:00.000Z', finishedAt: '2026-12-13T01:02:00.000Z',
    questionCount: 4, correctCount: 3, kind: 'test', wrongItems: []
  })];
  const remote = [{
    id: '22222222-2222-4222-8222-222222222222',
    section: 'FW', unitKey: 'FW/1', unitLabel: 'FW Page 1',
    startedAt: '2026-12-13T02:00:00.000Z', finishedAt: '2026-12-13T02:04:00.000Z',
    seoulDate: '2026-12-13', durationSec: 240, questionCount: 5, correctCount: 5,
    accuracy: 100, wrongItems: [], kind: 'test'
  }];
  const merged = StudyLog.mergeSessions(local, remote);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, '22222222-2222-4222-8222-222222222222');
  assert.equal(merged[0].synced, true);
  assert.equal(merged[1].synced, false);
  const again = StudyLog.mergeSessions(merged, remote);
  assert.equal(again.length, 2);
});

test('summary covers today, this week, section progress, and wrong words', () => {
  const now = Date.parse('2026-12-13T03:00:00.000Z');
  const sessions = [
    StudyLog.buildSession({
      id: '11111111-1111-4111-8111-111111111111',
      section: 'LF', unitKey: 'LF/1', unitLabel: 'LF Day 1',
      startedAt: '2026-12-13T01:00:00.000Z', finishedAt: '2026-12-13T01:02:00.000Z',
      questionCount: 10, correctCount: 9, kind: 'test',
      wrongItems: [{ id: 'LF1-1', word: 'pancake', ko: '팬케이크', section: 'LF', day: 1, misses: 1 }]
    }),
    StudyLog.buildSession({
      id: '22222222-2222-4222-8222-222222222222',
      section: 'LF', unitKey: 'LF/1', unitLabel: 'LF Day 1',
      startedAt: '2026-12-12T01:00:00.000Z', finishedAt: '2026-12-12T01:01:00.000Z',
      questionCount: 10, correctCount: 5, kind: 'test',
      wrongItems: [{ id: 'LF1-1', word: 'pancake', ko: '팬케이크', section: 'LF', day: 1, misses: 2 }]
    }),
    StudyLog.buildSession({
      id: '33333333-3333-4333-8333-333333333333',
      section: 'FW', unitKey: 'FW/1', unitLabel: 'FW Page 1',
      startedAt: '2026-12-07T01:00:00.000Z', finishedAt: '2026-12-07T01:04:00.000Z',
      questionCount: 0, correctCount: 0, kind: 'listen', wrongItems: []
    }),
    StudyLog.buildSession({
      id: '44444444-4444-4444-8444-444444444444',
      section: 'LF', unitKey: 'LF/2', unitLabel: 'LF Day 2',
      startedAt: '2026-11-01T01:00:00.000Z', finishedAt: '2026-11-01T01:05:00.000Z',
      questionCount: 10, correctCount: 8, kind: 'test', wrongItems: []
    })
  ];
  const sum = StudyLog.summarize(sessions, curriculum, now);
  assert.equal(sum.today.sessionCount, 1);
  assert.equal(sum.today.accuracy, 90);
  assert.equal(sum.today.daysStudied, 1);
  assert.equal(sum.thisWeek.daysStudied, 3);
  assert.equal(sum.thisWeek.accuracy, 70);
  assert.equal(sum.all.daysStudied, 4);
  assert.equal(sum.all.accuracy, 73);
  const lf = sum.sections[0];
  assert.equal(lf.days[0].status, 'mastered');
  assert.equal(lf.days[0].best, 90);
  assert.equal(lf.days[1].status, 'done');
  assert.equal(lf.days[2].status, 'none');
  assert.equal(sum.sections[1].days[0].status, 'done');
  assert.equal(sum.sections[1].days[0].best, null);
  assert.equal(sum.wrongWords[0].id, 'LF1-1');
  assert.equal(sum.wrongWords[0].misses, 3);
  assert.equal(StudyLog.formatMinutes(30), '1분 미만');
  assert.equal(StudyLog.formatMinutes(120), '2분');
  assert.equal(StudyLog.formatMinutes(3900), '1시간 5분');
  assert.equal(StudyLog.formatWhen('2026-12-13T01:05:00.000Z'), '12/13 10:05');
});

test('offline sessions sync later and a second device sees them', async () => {
  const server = [];
  let online = true;
  function handler(url, options) {
    const path = String(url);
    if (!online) return Promise.reject(new Error('offline'));
    if (path.endsWith('/v1/pair')) {
      const body = JSON.parse(options.body);
      if (body.code.trim() !== 'test-code') return Promise.resolve(json({ error: 'unauthorized' }, 401));
      return Promise.resolve(json({ token: 'device-' + server.length + '-' + Math.random() }));
    }
    if (options && options.method === 'POST') {
      const body = JSON.parse(options.body);
      body.sessions.forEach((s) => {
        if (!server.some((row) => row.id === s.id)) server.push(s);
      });
      return Promise.resolve(json({ saved: body.sessions.map((s) => s.id) }));
    }
    return Promise.resolve(json({ sessions: server, hasMore: false }));
  }
  function json(body, status = 200) {
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  }
  const tablet = StudyLog.createClient({ storage: memoryStorage(), apiBase: 'http://api', fetch: handler });
  assert.equal((await tablet.pair('test-code')).state, 'ok');
  const session = StudyLog.buildSession({
    id: '55555555-5555-4555-8555-555555555555',
    section: 'NS', unitKey: 'NS/4', unitLabel: 'NS Day 4',
    startedAt: '2026-12-13T01:00:00.000Z', finishedAt: '2026-12-13T01:02:00.000Z',
    questionCount: 10, correctCount: 6, kind: 'test',
    wrongItems: [{ id: 'NS4-1', word: 'island', ko: '섬', section: 'NS', day: 4, misses: 1 }]
  });
  online = false;
  tablet.addSession(session);
  const offline = await tablet.flush();
  assert.equal(offline.state, 'offline');
  assert.equal(tablet.sessions()[0].synced, false);
  online = true;
  const synced = await tablet.flush();
  assert.equal(synced.state, 'ok');
  assert.equal(tablet.sessions()[0].synced, true);
  assert.equal(server.length, 1);

  const phone = StudyLog.createClient({ storage: memoryStorage(), apiBase: 'http://api', fetch: handler });
  const seen = await phone.pair(' test-code ');
  assert.equal(seen.state, 'ok');
  assert.equal(phone.sessions().length, 1);
  assert.equal(phone.sessions()[0].unitKey, 'NS/4');
  assert.equal(phone.sessions()[0].wrongItems[0].word, 'island');
  phone.forget();
  assert.equal(phone.paired(), false);
  assert.equal(phone.sessions().length, 1);
});
