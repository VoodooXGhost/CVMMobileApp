const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/languagePreference.ts'), 'utf8');
const compiled = typescript.transpileModule(source, {
  compilerOptions: {
    module: typescript.ModuleKind.CommonJS,
    target: typescript.ScriptTarget.ES2020,
  },
}).outputText;
const languageModule = { exports: {} };
new Function('exports', 'module', compiled)(languageModule.exports, languageModule);
const { resolveAppLanguage } = languageModule.exports;

test('first install defaults to Portuguese and explicit saved language remains respected', () => {
  assert.equal(resolveAppLanguage(null), 'pt');
  assert.equal(resolveAppLanguage(undefined), 'pt');
  assert.equal(resolveAppLanguage('pt'), 'pt');
  assert.equal(resolveAppLanguage('en'), 'en');
  assert.equal(resolveAppLanguage('unsupported'), 'pt');
});
