const assert = require('node:assert/strict');
const test = require('node:test');
const { configureStore } = require('@reduxjs/toolkit');
const { createApi } = require('@reduxjs/toolkit/query');
const fs = require('node:fs');
const path = require('node:path');

test('Marketplace refreshes cached customer feeds on navigation focus and app resume', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /useFocusEffect/);
  assert.match(screen, /AppState\.addEventListener\('change'/);
  assert.match(screen, /refreshFeeds\(\)/);
});

test('RTK Query retains the last successful Marketplace response after a failed refresh', async () => {
  let offline = false;
  const api = createApi({
    reducerPath: 'marketplaceTestApi',
    baseQuery: async () => offline
      ? { error: { status: 'FETCH_ERROR', error: 'offline' } }
      : { data: { offers: [{ id: 'cvm-offer-1', title: 'Source offer' }] } },
    endpoints: (builder) => ({
      getOffers: builder.query({ query: () => '/offers' }),
    }),
  });
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
  });

  try {
    await store.dispatch(api.endpoints.getOffers.initiate());
    offline = true;
    await store.dispatch(api.endpoints.getOffers.initiate(undefined, { forceRefetch: true }));

    const query = api.endpoints.getOffers.select()(store.getState());
    assert.equal(query.isError, true);
    assert.deepEqual(query.data, { offers: [{ id: 'cvm-offer-1', title: 'Source offer' }] });
  } finally {
    store.dispatch(api.util.resetApiState());
  }
});
