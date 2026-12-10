const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { configureStore } = require('@reduxjs/toolkit');
const ts = require('typescript');

const origin = 'https://mobile.invalid';
const sourceDir = path.join(__dirname, '../src/services');
const compiled = new Map();

function loadApi(token) {
  // Keep the real slice, RTK Query, and normalizers; isolate native storage and session side effects.
  const boundaries = {
    'react-native': {},
    './storage': {
      platformStorage: {
        getItemAsync: async (key) => key === 'userToken' ? token : null,
      },
    },
    './logger': { logger: { log() {}, warn() {} } },
    '../config/runtime': {
      runtimeConfig: { apiUrl: origin, profile: 'prod' },
      getZeroRateRequestHeaders: () => ({}),
    },
    './session': {
      refreshAuthSession: async () => assert.fail('Unexpected session refresh'),
      invalidateAuthSession: async () => assert.fail('Unexpected session invalidation'),
    },
  };
  const modules = new Map();
  function load(filename) {
    if (modules.has(filename)) return modules.get(filename).exports;
    if (!compiled.has(filename)) {
      const source = readFileSync(filename, 'utf8');
      const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
        fileName: filename,
      });
      compiled.set(filename, new Function('require', 'exports', 'module', outputText));
    }
    const mod = { exports: {} };
    modules.set(filename, mod);
    compiled.get(filename)((name) => {
      if (Object.hasOwn(boundaries, name)) return boundaries[name];
      if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), `${name}.ts`));
      return require(name);
    }, mod.exports, mod);
    return mod.exports;
  }
  return load(path.join(sourceDir, 'apiSlice.ts')).apiSlice;
}

async function runQuery(t, endpoint, expectedPath, respond) {
  const token = randomUUID();
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (request) => {
    // Record only contract checks, never request headers or the bearer value.
    requests.push({
      canonicalUrl: request.url === `${origin}${expectedPath}`,
      method: request.method,
      bearerAttached: request.headers.get('authorization') === `Bearer ${token}`,
    });
    return respond();
  });

  const api = loadApi(token);
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
  });
  t.after(() => store.dispatch(api.util.resetApiState()));
  await store.dispatch(api.endpoints[endpoint].initiate(undefined, { subscribe: false }));
  assert.deepEqual(requests, [{ canonicalUrl: true, method: 'GET', bearerAttached: true }]);
  return api.endpoints[endpoint].select()(store.getState());
}

const publishedItem = {
  title: 'Fixture product',
  category: 'data',
  status: 'display_only',
  publication_status: 'display_only',
  display_only: true,
  visible_to_mobile: true,
  eligibility: { status: 'unknown', is_eligible: null },
  customer_display: { summary: 'Fixture description', benefit: 'Fixture benefit', price: 7, currency: 'MZN', validity: '1 day' },
  customer_action: { enabled: false },
};
const offers = [{ ...publishedItem, id: 81 }];
const cases = [
  {
    endpoint: 'getHomeData', url: '/api/v1/mobile/v1/home',
    payload: { profile: { first_name: 'Fixture' }, offers, hero_banners: [] },
    project: (data) => data.profile.first_name, expected: 'Fixture',
  },
  {
    endpoint: 'getOffersData', url: '/api/v1/mobile/v1/offers',
    payload: { offers }, project: (data) => data.offers.map(({ id }) => id), expected: [81],
  },
  {
    endpoint: 'getCvmMarketplace', url: '/api/v1/mobile/v1/offers',
    payload: { offers }, project: (data) => data.offers.map(({ id }) => id), expected: [81],
  },
  {
    endpoint: 'getCampaignsData', url: '/api/v1/mobile/v1/campaigns',
    payload: { campaigns: [{ ...publishedItem, id: 82 }] },
    project: (data) => data.campaigns.map(({ id }) => id), expected: ['82'],
  },
  {
    endpoint: 'getStorePackageCatalog', url: '/api/v1/mobile/v1/catalog/packages',
    payload: {
      packages: [{ ...publishedItem, id: 83, offer_id: 83, package_ref: 'fixture:package' }],
      services: [{
        id: 'fixture:credit-transfer', title: 'Fixture service', category: 'credit_transfer',
        status: 'information_only', visible_to_mobile: true, summary: 'Fixture information',
        amount_currency: 'MZN',
        limits: { minimum_per_transfer: 1, maximum_per_transfer: 2, maximum_per_day: 3, maximum_per_month: 4 },
        channel_instructions: [
          { channel: 'USSD', instruction: 'Fixture USSD instructions' },
          { channel: 'SMS', instruction: 'Fixture SMS instructions' },
        ],
        debit_note: 'Fixture debit note',
        actions: { purchase: false, transfer: false, sms: false, ussd: false },
      }],
      count: 1,
      categories: ['data'],
    },
    project: (data) => [data.packages.map(({ id }) => id), data.services.map(({ id }) => id)],
    expected: [['83'], ['fixture:credit-transfer']],
  },
  {
    endpoint: 'getAirtimeBalance', url: '/api/v1/mobile/v1/airtime/balance',
    payload: { airtime_balance: 7 }, project: (data) => data.airtimeBalance, expected: 7,
  },
];

const failures = [
  { status: 503, respond: () => Response.json({ error: { code: 'service_unavailable' } }, { status: 503 }) },
  { status: 'FETCH_ERROR', respond: () => { throw new TypeError('Simulated network failure'); } },
];

for (const { endpoint, url, payload, project, expected } of cases) {
  test(`${endpoint} fulfills a canonical authenticated GET with fixture data`, async (t) => {
    const query = await runQuery(t, endpoint, url, () => Response.json({ data: payload }));
    assert.equal(query.status, 'fulfilled');
    assert.deepEqual(project(query.data.data), expected);
  });

  for (const { status, respond } of failures) {
    test(`${endpoint} preserves ${status} as a rejection, not empty success`, async (t) => {
      const query = await runQuery(t, endpoint, url, respond);
      assert.equal(query.status, 'rejected');
      assert.equal(query.isSuccess, false);
      assert.equal(query.error?.status === status, true, 'expected transport failure status');
      assert.equal(query.data === undefined, true, 'failed GET must not publish feed data');
    });
  }
}
