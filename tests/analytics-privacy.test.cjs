const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/services/analytics.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText;

const storage = new Map();
let uploadedPayload;
let uploadedConfig;
let sessionTokens = { accessToken: null };
const runtimeConfig = { apiUrl: 'https://mobile.test', flags: { analyticsUploadEnabled: false } };
const mockRequire = (moduleName) => {
  if (moduleName === './storage') return { platformStorage: {
    getItemAsync: async (key) => storage.get(key) ?? null,
    setItemAsync: async (key, value) => storage.set(key, value),
    deleteItemAsync: async (key) => storage.delete(key),
  } };
  if (moduleName === './experiments') return { getExperimentAssignments: async () => ({}) };
  if (moduleName === './session') return { getStoredAuthTokens: async () => sessionTokens };
  if (moduleName === 'axios') return { post: async (_url, payload, config) => {
    uploadedPayload = payload;
    uploadedConfig = config;
    return { data: { accepted: payload.events.length } };
  } };
  if (moduleName === '../config/runtime') return { runtimeConfig };
  if (moduleName === './health') return { getHealthSnapshot: async () => ({}) };
  return require(moduleName);
};

const analyticsModule = { exports: {} };
new Function('require', 'exports', 'module', compiled)(
  mockRequire,
  analyticsModule.exports,
  analyticsModule,
);

test('analytics recursively removes credential and payment keys from objects and arrays', () => {
  const properties = {
    screen: 'store',
    profile: {
      accessToken: 'secret-access-token',
      nested: { PaN: '4111111111111111', label: 'safe' },
    },
    events: [
      { refresh_token: 'secret-refresh-token', value: 1 },
      { AUTHORIZATION: 'Bearer secret', Cvv: '123', value: 2 },
    ],
  };

  assert.deepEqual(analyticsModule.exports.redactProperties(properties), {
    screen: 'store',
    profile: { nested: { label: 'safe' } },
    events: [{ value: 1 }, { value: 2 }],
  });
});

test('analytics redaction safely handles cyclic property objects', () => {
  const properties = { event: 'test' };
  properties.self = properties;

  assert.deepEqual(analyticsModule.exports.redactProperties(properties), {
    event: 'test',
    self: '[Circular]',
  });
});

test('analytics sanitizes caller context before persisting a new event', async () => {
  storage.clear();
  await analyticsModule.exports.setAnalyticsIdentity('+258841234567');
  await analyticsModule.exports.track('store_view', { item: 'safe' }, {
    screen: 'store', authorization: 'Bearer secret', client_secret: 'private',
  });
  const [event] = JSON.parse(storage.get('analytics_queue_v1'));

  assert.deepEqual(event.context, { screen: 'store' });
  assert.notEqual(event.user_id, '+258841234567');
});

test('analytics upload requires a stored access token and preserves the queue while signed out', async () => {
  storage.clear();
  uploadedPayload = undefined;
  sessionTokens = { accessToken: null };
  storage.set('analytics_queue_v1', JSON.stringify([{ event_name: 'queued' }]));
  runtimeConfig.flags.analyticsUploadEnabled = true;

  const result = await analyticsModule.exports.flushToBackend();

  assert.equal(uploadedPayload, undefined);
  assert.equal(result.queue_depth, 1);
  runtimeConfig.flags.analyticsUploadEnabled = false;
});

test('analytics discards queued events when the authenticated identity changes', async () => {
  storage.clear();
  await analyticsModule.exports.setAnalyticsIdentity('account-one');
  await analyticsModule.exports.track('screen_view', { name: 'store' });

  await analyticsModule.exports.setAnalyticsIdentity('account-two');

  assert.equal(storage.get('analytics_queue_v1'), undefined);
});

test('legacy queued events are sanitized before export and backend upload', async () => {
  storage.clear();
  storage.set('analytics_queue_v1', JSON.stringify([{
    event_name: 'legacy', context: { session_token: 'old-token' },
    properties: [{ api_key: 'old-key', client_secret: 'old-secret', safe: true }],
  }]));

  const exported = await analyticsModule.exports.exportEvents();
  assert.equal(exported.includes('old-token'), false);
  assert.equal(exported.includes('old-key'), false);
  assert.equal(exported.includes('old-secret'), false);
  assert.equal(storage.get('analytics_queue_v1').includes('old-secret'), false);

  runtimeConfig.flags.analyticsUploadEnabled = true;
  sessionTokens = { accessToken: 'valid-access-token' };
  await analyticsModule.exports.flushToBackend();
  assert.equal(JSON.stringify(uploadedPayload).includes('old-token'), false);
  assert.equal(JSON.stringify(uploadedPayload).includes('old-key'), false);
  assert.equal(JSON.stringify(uploadedPayload).includes('old-secret'), false);
  assert.equal(uploadedConfig.headers.Authorization, 'Bearer valid-access-token');
  runtimeConfig.flags.analyticsUploadEnabled = false;
  sessionTokens = { accessToken: null };
});
