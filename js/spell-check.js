/* Typed spelling: trim, ignore case, and mark the letters that differ. */
(function (root) {
  function shown(value) {
    return String(value || '').trim().replace(/\s+/g, ' ');
  }

  function normalize(value) {
    return shown(value).toLowerCase();
  }

  function match(typed, expected) {
    const got = normalize(typed);
    return got.length > 0 && got === normalize(expected);
  }

  function diff(typed, expected) {
    const got = shown(typed);
    const ans = shown(expected);
    const n = Math.max(got.length, ans.length);
    const mine = [];
    const theirs = [];
    for (let i = 0; i < n; i++) {
      const g = got[i] || '';
      const t = ans[i] || '';
      const same = g && t && g.toLowerCase() === t.toLowerCase();
      if (g) mine.push({ ch: g, state: g === ' ' ? 'sp' : same ? 'ok' : 'bad' });
      if (t) theirs.push({ ch: t, state: t === ' ' ? 'sp' : same ? 'ok' : g ? 'bad' : 'miss' });
    }
    return { mine: mine, theirs: theirs, match: match(typed, expected) };
  }

  function hint(expected) {
    const ans = shown(expected);
    const chars = [...ans];
    const count = chars.filter(function (ch) { return ch !== ' '; }).length;
    let used = false;
    const boxes = chars.map(function (ch) {
      if (ch === ' ') return { ch: ' ', state: 'sp' };
      if (!used) { used = true; return { ch: ch, state: 'ok' }; }
      return { ch: '', state: 'box' };
    });
    const first = chars.find(function (ch) { return ch !== ' '; }) || '';
    return { first: first, count: count, boxes: boxes };
  }

  root.SpellCheck = { shown: shown, normalize: normalize, match: match, diff: diff, hint: hint };
})(typeof globalThis !== 'undefined' ? globalThis : this);
