const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { createApi } = require('@reduxjs/toolkit/query');

const compile = (source, filename, mockRequire) => {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: filename,
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'exports', 'module', output)(mockRequire, module.exports, module);
  return module.exports;
};

const loadStoreWithApi = (apiSlice) => {
  const source = fs.readFileSync(path.join(__dirname, '../src/store/index.ts'), 'utf8');
  return compile(source, 'store/index.ts', (name) => {
    if (name === '@reduxjs/toolkit') return require('@reduxjs/toolkit');
    if (name === '../services/apiSlice') return { apiSlice };
    return require(name);
  });
};

test('resetting the app API cache removes data from the previous account', async () => {
  const apiSlice = createApi({
    reducerPath: 'testApi',
    baseQuery: async () => ({ data: null }),
    endpoints: (builder) => ({
      getPrivateProfile: builder.query({ query: () => '/profile' }),
    }),
  });
  const { store, resetApiCache } = loadStoreWithApi(apiSlice);

  await store.dispatch(apiSlice.util.upsertQueryData('getPrivateProfile', undefined, { owner: 'account-a' }));
  assert.deepEqual(
    apiSlice.endpoints.getPrivateProfile.select()(store.getState()).data,
    { owner: 'account-a' },
  );

  try {
    if (typeof resetApiCache === 'function') resetApiCache();
    assert.equal(apiSlice.endpoints.getPrivateProfile.select()(store.getState()).data, undefined);
  } finally {
    store.dispatch(apiSlice.util.resetApiState());
  }
});

const loadAuthProvider = (resetApiCache, clearAuthSession = async () => {}, clearCampaignState = async () => {}, persistSession = async () => {}, invalidateSession = async () => {}) => {
  const authSource = fs.readFileSync(path.join(__dirname, '../src/services/auth.context.tsx'), 'utf8');
  const invalidationListeners = [];
  let effectIndex = 0;
  const react = {
    createContext: () => ({ Provider: {} }),
    createElement: (_type, props, children) => ({ props: { ...props, children } }),
    useState: (initial) => [initial, () => {}],
    useContext: () => undefined,
    useEffect: (effect) => {
      // Run only the invalidation subscription; mount-time storage and timers are outside this contract.
      if (effectIndex++ === 1) effect();
    },
  };
  const mockRequire = (name) => {
    if (name === 'react') return { ...react, default: react };
    if (name === 'react-native') return {
      AppState: { addEventListener: () => ({ remove() {} }) },
      Platform: { OS: 'test' },
    };
    if (name === 'axios') return { default: {
      post: async () => ({ data: { access_token: 'new-access-token-for-account-b' } }),
    } };
    if (name === '../config/runtime') return {
      getZeroRateRequestHeaders: () => ({}),
      runtimeConfig: { apiUrl: 'https://mobile.test' },
    };
    if (name === './analytics') return {
      flushToBackend: async () => {}, setAnalyticsIdentity: async () => {}, track: async () => {},
    };
    if (name === './logger') return { logger: { warn() {}, error() {} } };
    if (name === './campaigns') return { clearCampaignAccountState: clearCampaignState };
    if (name === './storage') return { platformStorage: { setItemAsync: async () => {}, deleteItemAsync: async () => {} } };
    if (name === './session') return {
      clearAuthSession,
      getDeviceIdentifier: async () => 'test-device',
      getStoredAuthTokens: async () => ({ accessToken: null, refreshToken: null, userData: null }),
      getStoredMsisdn: async () => null,
      mapAuthPayload: (data) => ({
        accessToken: data.access_token,
        refreshToken: null,
        userData: { msisdn: '258840000001' },
      }),
      persistAuthSession: persistSession, invalidateAuthSession: invalidateSession, persistStoredMsisdn: async () => {},
      clearStoredMsisdn: async () => {}, registerMobileDevice: async () => {},
      revokeRemoteSession: async () => {}, refreshAuthSession: async () => null,
      subscribeAuthSessionInvalidation: (listener) => {
        invalidationListeners.push(listener);
        return () => {};
      },
      shouldRefreshStoredSession: async () => false, getSessionProvenance: async () => null,
    };
    if (name === '../store') return { resetApiCache };
    if (name === './googleAuth') return {
      googleSignOut: async () => {}, googleSignIn: async () => 'google-token',
    };
    throw new Error(`Unexpected auth test dependency: ${name}`);
  };
  const { AuthProvider } = compile(authSource, 'services/auth.context.tsx', mockRequire);
  const previousSetInterval = global.setInterval;
  global.setInterval = () => ({ unref() {} });
  try {
    const auth = AuthProvider({ children: null }).props.value;
    return { auth, invalidationListeners };
  } finally {
    global.setInterval = previousSetInterval;
  }
};

test('logout clears the API cache before another account can use the app', async () => {
  let resets = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; });

  await auth.signOut();

  assert.equal(resets, 1);
});

test('logout clears the API cache even if persisted session cleanup fails', async () => {
  let resets = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; }, async () => {
    throw new Error('secure storage unavailable');
  });

  await assert.rejects(auth.signOut(), /secure storage unavailable/);

  assert.equal(resets, 1);
});

test('session invalidation clears the API cache', () => {
  let resets = 0;
  let campaignStateClears = 0;
  const { invalidationListeners } = loadAuthProvider(() => { resets += 1; }, async () => {}, async () => { campaignStateClears += 1; });

  invalidationListeners[0]();

  assert.equal(resets, 1);
  assert.equal(campaignStateClears, 1);
});

test('a persisted logout tombstone prevents leftover credentials from restoring on restart', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/session.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const values = new Map();
  let failCredentialDeletes = false;
  const storage = {
    getItemAsync: async (key) => values.get(key) ?? null,
    setItemAsync: async (key, value) => values.set(key, value),
    deleteItemAsync: async (key) => {
      if (failCredentialDeletes && ['userToken', 'refreshToken'].includes(key)) throw new Error('secure storage unavailable');
      values.delete(key);
    },
  };
  const mockRequire = (name) => {
    if (name === './storage') return { platformStorage: storage };
    if (name === 'react-native') return { Platform: { OS: 'test' } };
    if (name === '../config/runtime') return { runtimeConfig: { apiUrl: 'https://mobile.test' }, getZeroRateRequestHeaders: () => ({}) };
    if (name === './logger') return { logger: { log() {}, warn() {} } };
    if (name === './pushNotifications') return { requestPushRegistrationState: async () => ({}) };
    if (name === 'axios') return { default: { post: async () => ({ data: {} }) } };
    return require(name);
  };
  const module = { exports: {} };
  new Function('require', 'exports', 'module', compiled)(mockRequire, module.exports, module);

  await module.exports.persistAuthSession({ accessToken: 'valid-access-token', refreshToken: 'valid-refresh-token', userData: { msisdn: '258840000001' } });
  failCredentialDeletes = true;
  await assert.rejects(module.exports.invalidateAuthSession(), /secure storage unavailable/);
  assert.deepEqual(await module.exports.getStoredAuthTokens(), { accessToken: null, refreshToken: null, userData: null });
  assert.equal(await module.exports.getSessionProvenance(), null);

  failCredentialDeletes = false;
  await module.exports.persistAuthSession({ accessToken: 'new-valid-access-token', refreshToken: 'new-valid-refresh-token', userData: { msisdn: '258840000002' } });
  assert.equal((await module.exports.getStoredAuthTokens()).accessToken, 'new-valid-access-token');
});

test('switching the linked account clears the previous account API cache', async () => {
  let resets = 0;
  let campaignStateClears = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; }, async () => {}, async () => { campaignStateClears += 1; });
  await auth.clearMsisdn();
  assert.equal(resets, 1);
  assert.equal(campaignStateClears, 1);
});

test('starting a new PIN login clears the previous account API cache', async () => {
  let resets = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; });
  const previousWarn = console.warn;
  console.warn = () => {};
  try {
    await auth.signIn('258840000002', '1234');
  } finally {
    console.warn = previousWarn;
  }

  assert.equal(resets, 1);
});

test('PIN login fails closed and invalidates a partially persisted session', async () => {
  let invalidations = 0;
  const { auth } = loadAuthProvider(
    () => {},
    async () => {},
    async () => {},
    async () => { throw new Error('secure storage unavailable'); },
    async () => { invalidations += 1; },
  );
  const previousWarn = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(auth.signIn('258840000001', '1234'), /securely save/i);
  } finally {
    console.warn = previousWarn;
  }

  assert.equal(invalidations, 1);
});

test('successful Google sign-in clears the previous account API cache', async () => {
  let resets = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; });

  await auth.signInWithGoogle();

  assert.equal(resets, 1);
});

test('linking a Google account clears the previous account API cache', async () => {
  let resets = 0;
  const { auth } = loadAuthProvider(() => { resets += 1; });

  await auth.linkGoogleAccount('google-sub', '258840000003', '123456');

  assert.equal(resets, 1);
});
