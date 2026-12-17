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
let intentShouldFail = false;
let linkShouldFail = false;
const platform = { OS: 'android' };
const moduleExports = { exports: {} };
const mockRequire = (moduleName) => {
  if (moduleName === 'react-native') {
    return {
      Linking: {
        openURL: async (uri) => {
          if (linkShouldFail) throw new Error('No URI handler');
          linkCalls.push(uri);
        },
      },
      Platform: platform,
    };
  }
  if (moduleName === 'expo-intent-launcher') {
    return {
      startActivityAsync: async (...args) => {
        intentCalls.push(args);
        if (intentShouldFail) throw new Error('No DIAL activity');
      },
    };
  }
  return require(moduleName);
};
new Function('require', 'exports', 'module', compiled)(mockRequire, moduleExports.exports, moduleExports);
const { openUssdDialer } = moduleExports.exports;

test('Android issues a DIAL intent with the validated code and never directly calls', async () => {
  intentShouldFail = false;
  linkShouldFail = false;
  await openUssdDialer('*123#');
  assert.deepEqual(intentCalls, [[
    'android.intent.action.DIAL',
    { data: 'tel:*123%23', flags: 268435456 },
  ]]);
  assert.deepEqual(linkCalls, []);
});

test('Android falls back to the dial URI when the intent launcher has no handler', async () => {
  intentCalls.length = 0;
  linkCalls.length = 0;
  intentShouldFail = true;
  linkShouldFail = false;
  await openUssdDialer('*123#');
  assert.deepEqual(intentCalls, [
    ['android.intent.action.DIAL', { data: 'tel:*123%23', flags: 268435456 }],
    ['android.intent.action.DIAL', { data: 'tel:%2A123%23', flags: 268435456 }],
    ['android.intent.action.DIAL', { data: 'tel:*123#', flags: 268435456 }],
    ['android.intent.action.VIEW', { data: 'tel:*123%23', flags: 268435456 }],
    ['android.intent.action.VIEW', { data: 'tel:%2A123%23', flags: 268435456 }],
    ['android.intent.action.VIEW', { data: 'tel:*123#', flags: 268435456 }],
  ]);
  assert.deepEqual(linkCalls, ['tel:*123%23']);
  intentShouldFail = false;
});

test('reports the approved code when Android has no dialer or URI handler', async () => {
  intentShouldFail = true;
  linkShouldFail = true;
  await assert.rejects(
    openUssdDialer('*123#'),
    (error) => error.code === 'ussd_dialer_unavailable' && error.ussdCode === '*123#',
  );
  intentShouldFail = false;
  linkShouldFail = false;
});

test('invalid CVM USSD targets are rejected before reaching the native dialer', async () => {
  intentShouldFail = false;
  linkShouldFail = false;
  intentCalls.length = 0;
  await assert.rejects(openUssdDialer('*123#;1'), /invalid/i);
  assert.equal(intentCalls.length, 0);
});

test('non-Android fallback opens a prefilled dialer URI, not a call action', async () => {
  intentShouldFail = false;
  linkShouldFail = false;
  linkCalls.length = 0;
  platform.OS = 'ios';
  await openUssdDialer('*123#');
  assert.deepEqual(linkCalls, ['tel:*123%23']);
});
