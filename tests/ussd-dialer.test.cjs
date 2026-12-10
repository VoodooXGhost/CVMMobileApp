const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const sourcePath = path.join(__dirname, '../src/services/ussdDialer.ts');
const compiled = typescript.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
  compilerOptions: {
    module: typescript.ModuleKind.CommonJS,
    target: typescript.ScriptTarget.ES2020,
  },
}).outputText;
const nativeCalls = [];
const linkCalls = [];
const intentCalls = [];
const platform = { OS: 'android' };
const moduleExports = { exports: {} };
const mockRequire = (moduleName) => {
  if (moduleName === 'react-native') {
    return {
      Linking: { openURL: async (uri) => linkCalls.push(uri) },
      Platform: platform,
    };
  }
  if (moduleName === 'expo-intent-launcher') {
    return {
      startActivityAsync: async (...args) => { intentCalls.push(args); },
    };
  }
  return require(moduleName);
};
new Function('require', 'exports', 'module', compiled)(mockRequire, moduleExports.exports, moduleExports);
const { openUssdDialer } = moduleExports.exports;

test('Android issues a DIAL intent with the validated code and never directly calls', async () => {
  await openUssdDialer('*123#');
  assert.deepEqual(intentCalls, [[
    'android.intent.action.DIAL',
    { data: 'tel:*123%23' },
  ]]);
  assert.deepEqual(linkCalls, []);
});

test('invalid CVM USSD targets are rejected before reaching the native dialer', async () => {
  await assert.rejects(openUssdDialer('*123#;1'), /invalid/i);
  assert.equal(intentCalls.length, 1);
});

test('non-Android fallback opens a prefilled dialer URI, not a call action', async () => {
  platform.OS = 'ios';
  await openUssdDialer('*123#');
  assert.deepEqual(linkCalls, ['tel:*123%23']);
});
