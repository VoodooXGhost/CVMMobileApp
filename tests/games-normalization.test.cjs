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

const { normalizeGamificationPayload } = moduleUnderTest.exports;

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
