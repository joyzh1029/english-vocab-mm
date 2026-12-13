/* Learning records: local sessions, summaries, and cloud sync.
   The family access code is never stored here — only a device token. */
(function (root) {
  const LOG_KEY = 'mmvocab_log_v1';
  const SECTIONS = ['LF', 'NS', 'FW', 'GR', 'WR', 'MIX'];
  const MAX_SESSIONS = 2000;

  function seoulParts(ms) {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    const map = {};
    fmt.formatToParts(new Date(ms)).forEach(function (p) { if (p.type !== 'literal') map[p.type] = p.value; });
    if (map.hour === '24') map.hour = '00';
    return map;
  }

  function seoulDate(ms) {
    const p = seoulParts(ms);
    return p.year + '-' + p.month + '-' + p.day;
  }

  function weekdayMonday0(dateStr) {
    const sun0 = new Date(dateStr + 'T00:00:00Z').getUTCDay();
    return (sun0 + 6) % 7;
  }

  function addDays(dateStr, days) {
    const t = Date.parse(dateStr + 'T00:00:00Z') + days * 86400000;
    return new Date(t).toISOString().slice(0, 10);
  }

  function weekRange(ms) {
    const date = seoulDate(ms);
    const idx = weekdayMonday0(date);
    return { start: addDays(date, -idx), end: addDays(date, 6 - idx) };
  }

  function byFinishedDesc(a, b) {
    if (a.finishedAt === b.finishedAt) return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    return a.finishedAt < b.finishedAt ? 1 : -1;
  }

  function capSessions(sessions) {
    if (sessions.length <= MAX_SESSIONS) return sessions.slice().sort(byFinishedDesc);
    const unsynced = sessions.filter(function (s) { return !s.synced; });
    const room = Math.max(0, MAX_SESSIONS - unsynced.length);
    const synced = sessions.filter(function (s) { return s.synced; }).sort(byFinishedDesc).slice(0, room);
    return unsynced.concat(synced).sort(byFinishedDesc);
  }

  function buildSession(input) {
    const startedMs = new Date(input.startedAt).getTime();
    const finishedMs = new Date(input.finishedAt).getTime();
    let durationSec = Math.round((finishedMs - startedMs) / 1000);
    if (!Number.isFinite(durationSec) || durationSec < 0) durationSec = 0;
    if (durationSec > 7200) durationSec = 7200;
    const questionCount = input.questionCount | 0;
    const correctCount = input.correctCount | 0;
    const kind = input.kind === 'listen' ? 'listen' : input.kind === 'spell' ? 'spell' : 'test';
    return {
      id: input.id || crypto.randomUUID(),
      section: input.section,
      unitKey: String(input.unitKey || ''),
      unitLabel: String(input.unitLabel || ''),
      startedAt: new Date(startedMs).toISOString(),
      finishedAt: new Date(finishedMs).toISOString(),
      seoulDate: seoulDate(finishedMs),
      durationSec: durationSec,
      questionCount: questionCount,
      correctCount: correctCount,
      accuracy: questionCount > 0 ? Math.round(correctCount / questionCount * 100) : null,
      wrongItems: (input.wrongItems || []).map(function (it) {
        return {
          id: String(it.id),
          word: String(it.word),
          ko: String(it.ko || ''),
          section: it.section || input.section,
          day: it.day == null ? null : it.day,
          misses: it.misses > 0 ? it.misses : 1
        };
      }),
      kind: kind,
      synced: false
    };
  }

  function mergeSessions(local, remote) {
    const map = new Map();
    (local || []).forEach(function (s) { map.set(s.id, s); });
    (remote || []).forEach(function (s) {
      map.set(s.id, Object.assign({}, s, { synced: true }));
    });
    return capSessions(Array.from(map.values()));
  }

  function weightedAccuracy(rows) {
    let questions = 0;
    let correct = 0;
    rows.forEach(function (s) {
      if (s.kind === 'listen' || !s.questionCount) return;
      questions += s.questionCount;
      correct += s.correctCount;
    });
    return { questions: questions, correct: correct, accuracy: questions ? Math.round(correct / questions * 100) : null };
  }

  function summarize(sessions, curriculum, now) {
    const list = sessions || [];
    const today = seoulDate(now);
    const week = weekRange(now);
    const todayRows = list.filter(function (s) { return s.seoulDate === today; });
    const weekRows = list.filter(function (s) { return s.seoulDate >= week.start && s.seoulDate <= week.end; });
    function block(rows) {
      const acc = weightedAccuracy(rows);
      const dates = {};
      let seconds = 0;
      rows.forEach(function (s) { dates[s.seoulDate] = 1; seconds += s.durationSec || 0; });
      return {
        sessionCount: rows.length,
        minutes: seconds,
        daysStudied: Object.keys(dates).length,
        dates: Object.keys(dates).sort(),
        questions: acc.questions,
        correct: acc.correct,
        accuracy: acc.accuracy
      };
    }
    const sections = (curriculum || []).map(function (c) {
      const days = (c.days || []).map(function (day) {
        const key = c.section + '/' + day;
        const rows = list.filter(function (s) { return s.unitKey === key; });
        let best = null;
        rows.forEach(function (s) {
          if (s.kind === 'listen' || s.accuracy == null) return;
          if (best == null || s.accuracy > best) best = s.accuracy;
        });
        const status = !rows.length ? 'none' : best != null && best >= 90 ? 'mastered' : 'done';
        return { day: day, status: status, best: best, sessions: rows.length };
      });
      return {
        section: c.section,
        title: c.title,
        ko: c.ko,
        zh: c.zh,
        unit: c.unit,
        days: days,
        done: days.filter(function (d) { return d.status !== 'none'; }).length,
        mastered: days.filter(function (d) { return d.status === 'mastered'; }).length
      };
    });
    const wrong = new Map();
    list.forEach(function (s) {
      (s.wrongItems || []).forEach(function (it) {
        const prev = wrong.get(it.id) || { id: it.id, word: it.word, ko: it.ko, section: it.section, day: it.day, misses: 0, last: s.finishedAt };
        prev.misses += it.misses || 1;
        prev.word = it.word || prev.word;
        prev.ko = it.ko || prev.ko;
        if (s.finishedAt > prev.last) prev.last = s.finishedAt;
        wrong.set(it.id, prev);
      });
    });
    const wrongWords = Array.from(wrong.values()).sort(function (a, b) {
      if (b.misses !== a.misses) return b.misses - a.misses;
      return a.last < b.last ? 1 : -1;
    });
    const weekDates = [];
    for (let i = 0; i < 7; i++) weekDates.push(addDays(week.start, i));
    return {
      todayDate: today,
      week: week,
      weekDates: weekDates,
      today: block(todayRows),
      thisWeek: block(weekRows),
      all: block(list),
      sections: sections,
      wrongWords: wrongWords
    };
  }

  function formatMinutes(sec) {
    sec = Math.max(0, sec | 0);
    if (sec < 60) return '1분 미만';
    const m = Math.round(sec / 60);
    if (m < 60) return m + '분';
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm ? h + '시간 ' + rm + '분' : h + '시간';
  }

  function formatWhen(iso) {
    const p = seoulParts(Date.parse(iso));
    return p.month + '/' + p.day + ' ' + p.hour + ':' + p.minute;
  }

  function emptyState() { return { token: null, sessions: [] }; }

  function loadState(storage) {
    try {
      const raw = storage.getItem(LOG_KEY);
      if (!raw) return emptyState();
      const o = JSON.parse(raw);
      return {
        token: typeof o.token === 'string' && o.token ? o.token : null,
        sessions: Array.isArray(o.sessions) ? o.sessions : []
      };
    } catch (e) {
      return emptyState();
    }
  }

  function saveState(storage, state) {
    storage.setItem(LOG_KEY, JSON.stringify({ token: state.token, sessions: state.sessions }));
  }

  function strip(session) {
    return {
      id: session.id,
      section: session.section,
      unitKey: session.unitKey,
      unitLabel: session.unitLabel,
      startedAt: session.startedAt,
      finishedAt: session.finishedAt,
      seoulDate: session.seoulDate,
      durationSec: session.durationSec,
      questionCount: session.questionCount,
      correctCount: session.correctCount,
      accuracy: session.accuracy,
      wrongItems: session.wrongItems,
      kind: session.kind || 'test'
    };
  }

  function createClient(opts) {
    const storage = opts.storage;
    const fetchImpl = opts.fetch || root.fetch.bind(root);
    const apiBase = String(opts.apiBase || '').replace(/\/$/, '');
    let state = loadState(storage);
    let last = { state: state.token ? 'idle' : 'unpaired' };
    let chain = Promise.resolve();

    function persist() { saveState(storage, state); }

    async function pull(token) {
      let since = '';
      let sinceId = '';
      const remote = [];
      for (let page = 0; page < 40; page++) {
        const url = new URL(apiBase + '/v1/sessions');
        if (since) url.searchParams.set('since', since);
        if (sinceId) url.searchParams.set('sinceId', sinceId);
        const res = await fetchImpl(url, { headers: { authorization: 'Bearer ' + token } });
        if (res.status === 401) return { unauthorized: true, remote: remote };
        if (!res.ok) throw new Error('pull');
        const data = await res.json();
        const rows = data.sessions || [];
        remote.push.apply(remote, rows);
        if (!data.hasMore || !rows.length) break;
        const lastRow = rows[rows.length - 1];
        since = lastRow.finishedAt;
        sinceId = lastRow.id;
      }
      return { unauthorized: false, remote: remote };
    }

    async function push(token, pending) {
      const saved = [];
      for (let i = 0; i < pending.length; i += 20) {
        const chunk = pending.slice(i, i + 20).map(strip);
        const res = await fetchImpl(apiBase + '/v1/sessions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify({ sessions: chunk })
        });
        if (res.status === 401) return { unauthorized: true, saved: saved };
        if (!res.ok) throw new Error('push');
        const data = await res.json();
        (data.saved || []).forEach(function (id) { saved.push(id); });
      }
      return { unauthorized: false, saved: saved };
    }

    async function flushOnce() {
      if (!state.token) { last = { state: 'unpaired' }; return last; }
      const token = state.token;
      const pending = state.sessions.filter(function (s) { return !s.synced; });
      try {
        if (pending.length) {
          const pushed = await push(token, pending);
          if (pushed.unauthorized) { state.token = null; persist(); last = { state: 'unauthorized' }; return last; }
          const ok = new Set(pushed.saved);
          state.sessions.forEach(function (s) { if (ok.has(s.id)) s.synced = true; });
          persist();
        }
        const pulled = await pull(token);
        if (pulled.unauthorized) { state.token = null; persist(); last = { state: 'unauthorized' }; return last; }
        state.sessions = mergeSessions(state.sessions, pulled.remote);
        persist();
        last = { state: 'ok' };
        return last;
      } catch (e) {
        last = { state: 'offline' };
        return last;
      }
    }

    function flush() {
      const run = chain.then(flushOnce, flushOnce);
      chain = run.then(function () {}, function () {});
      return run;
    }

    return {
      paired: function () { return !!state.token; },
      sessions: function () { return state.sessions; },
      lastStatus: function () { return last; },
      summary: function (curriculum, now) { return summarize(state.sessions, curriculum, now || Date.now()); },
      addSession: function (session) {
        state.sessions = mergeSessions(state.sessions, []);
        if (!state.sessions.some(function (s) { return s.id === session.id; })) {
          state.sessions = capSessions(state.sessions.concat([session]));
        }
        persist();
      },
      forget: function () { state.token = null; last = { state: 'unpaired' }; persist(); },
      pair: async function (code) {
        try {
          const res = await fetchImpl(apiBase + '/v1/pair', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ code: String(code || '').trim() })
          });
          if (res.status === 401) { last = { state: 'wrong' }; return last; }
          if (res.status === 429) { last = { state: 'slow' }; return last; }
          if (!res.ok) { last = { state: 'error' }; return last; }
          const data = await res.json();
          if (!data.token) { last = { state: 'error' }; return last; }
          state.token = data.token;
          persist();
          return flushOnce();
        } catch (e) {
          last = { state: 'offline' };
          return last;
        }
      },
      flush: flush
    };
  }

  root.StudyLog = {
    SECTIONS: SECTIONS,
    LOG_KEY: LOG_KEY,
    seoulParts: seoulParts,
    seoulDate: seoulDate,
    weekRange: weekRange,
    buildSession: buildSession,
    mergeSessions: mergeSessions,
    summarize: summarize,
    formatMinutes: formatMinutes,
    formatWhen: formatWhen,
    loadState: loadState,
    createClient: createClient
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
