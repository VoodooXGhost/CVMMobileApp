const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/games.ts'), 'utf8');
const compiled = typescript.transpileModule(source, {
  compilerOptions: {
    module: typescript.ModuleKind.CommonJS,
    target: typescript.ScriptTarget.ES2020,
  },
}).outputText;
const moduleUnderTest = { exports: {} };
new Function('require', 'exports', 'module', compiled)(require, moduleUnderTest.exports, moduleUnderTest);

const { normalizeGamificationPayload, normalizeGamesPayload, getPrimaryGame, getGameByType } = moduleUnderTest.exports;

test('missing or incomplete CVM gamification data cannot enable a reward spin', () => {
  assert.equal(normalizeGamificationPayload(undefined), null);
  assert.equal(normalizeGamificationPayload({ current_streak: 0 }), null);
  assert.equal(normalizeGamificationPayload({ current_streak: null, milestone_target: 7, can_spin_today: false }), null);
  assert.deepEqual(
    normalizeGamificationPayload({ current_streak: 2, milestone_target: 7, can_spin_today: false }),
    { current_streak: 2, milestone_target: 7, can_spin_today: false, last_spin_date: null },
  );
  assert.equal(
    normalizeGamificationPayload({ current_streak: 2, milestone_target: 7, can_spin_today: true })?.can_spin_today,
    true,
  );
});

test('games require CVM-owned stable identity and copy before becoming visible', () => {
  const payload = normalizeGamesPayload({ games: [
    { id: 8, type: 'spin_wheel', title: 'Spin', active: true },
    { type: 'daily_streak', title: 'Daily streak', active: true },
    { id: 10, title: 'Untyped game', active: true },
    { id: 11, type: 'daily_streak', active: true },
  ] });

  assert.deepEqual(payload.games.map(({ id }) => id), [8]);
  assert.equal(getPrimaryGame(payload)?.id, 8);
  assert.equal(getGameByType(payload, 'daily_streak'), null);
  assert.equal(payload.source, 'backend');
});
