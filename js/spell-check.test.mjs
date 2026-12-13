import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync(new URL('./spell-check.js', import.meta.url), 'utf8');
const context = { console };
vm.createContext(context);
vm.runInContext(code, context);
const { SpellCheck } = context;

test('typed spelling ignores case and surrounding spaces', () => {
  assert.equal(SpellCheck.match(' Pancake ', 'pancake'), true);
  assert.equal(SpellCheck.match('HOT   DOG', 'hot dog'), true);
  assert.equal(SpellCheck.match('hotdog', 'hot dog'), false);
  assert.equal(SpellCheck.match('   ', 'pancake'), false);
  assert.equal(SpellCheck.match('', 'pancake'), false);
});

test('wrong letters are marked and the correct spelling stays visible', () => {
  const diff = SpellCheck.diff('pancace', 'pancake');
  assert.equal(diff.match, false);
  assert.equal(diff.mine.map((c) => c.state).join(','), 'ok,ok,ok,ok,ok,bad,ok');
  assert.equal(diff.mine[5].ch, 'c');
  assert.equal(diff.theirs[5].ch, 'k');
  assert.equal(diff.theirs[5].state, 'bad');
});

test('a shorter answer shows the missing letters', () => {
  const diff = SpellCheck.diff('pan', 'pancake');
  assert.equal(diff.theirs.filter((c) => c.state === 'miss').map((c) => c.ch).join(''), 'cake');
});

test('hint gives the first letter and the letter count', () => {
  const hint = SpellCheck.hint(' hot dog ');
  assert.equal(hint.first, 'h');
  assert.equal(hint.count, 6);
  assert.equal(hint.boxes[0].ch, 'h');
  assert.equal(hint.boxes[0].state, 'ok');
  assert.equal(hint.boxes.filter((c) => c.state === 'box').length, 5);
  assert.ok(hint.boxes.some((c) => c.state === 'sp'));
});
