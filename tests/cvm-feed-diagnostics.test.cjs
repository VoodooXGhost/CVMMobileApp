const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/feedDiagnostics.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('exports', compiled)(mod.exports);
const { describeFeedFailure } = mod.exports;

test('validation diagnostics expose only an allowlisted feed name and statuses', () => {
  const error = { status: 'PARSING_ERROR', originalStatus: 403, data: 'private', error: 'secret' };
  assert.deepEqual(describeFeedFailure('validation', 'getHomeData', error), {
    endpoint: 'getHomeData', status: 'PARSING_ERROR', httpStatus: 403,
  });
  assert.deepEqual(describeFeedFailure('validation', 'getStorePackageCatalog', { status: 503 }), {
    endpoint: 'getStorePackageCatalog', status: 503,
  });
  assert.equal(describeFeedFailure('prod', 'getHomeData', error), null);
  assert.equal(describeFeedFailure('validation', 'token-bearing-unknown', error), null);
  assert.deepEqual(describeFeedFailure('validation', 'getCvmMarketplace', { status: 'private' }), {
    endpoint: 'getCvmMarketplace', status: 'UNKNOWN',
  });
});
