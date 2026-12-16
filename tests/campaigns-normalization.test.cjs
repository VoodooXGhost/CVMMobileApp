const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const campaignSource = fs.readFileSync(
  path.join(__dirname, '../src/services/campaigns.ts'),
  'utf8',
);
const compiled = typescript.transpileModule(campaignSource, {
  compilerOptions: {
    module: typescript.ModuleKind.CommonJS,
    target: typescript.ScriptTarget.ES2020,
  },
}).outputText;
const campaignModule = { exports: {} };
const mockRequire = (moduleName) => {
  if (moduleName === 'react-native') {
    return { Alert: { alert() {} }, Linking: {}, Platform: { OS: 'test' } };
  }
  if (moduleName === './storage') {
    return { platformStorage: {} };
  }
  return require(moduleName);
};
new Function('require', 'exports', 'module', compiled)(
  mockRequire,
  campaignModule.exports,
  campaignModule,
);

const {
  normalizeCampaignFeed,
  resolveCurrentCustomerActionItem,
  normalizeCampaignItem,
  normalizeOfferAsCampaignItem,
  normalizeCustomerOffers,
  normalizeCustomerBundleCatalog,
  normalizeInformationOnlyServices,
  normalizeCustomerOfferForDisplay,
  applyCustomerLocalization,
  shouldShowMarketplacePicks,
  getCampaignFeedState,
  getMarketplaceFeedStates,
  makeCustomerItemsReadOnly,
  shouldTreatCustomerFeedAsStale,
  shouldShowMarketplaceCategoryEmpty,
  CUSTOMER_CAMPAIGNS_FEED_PATHS,
  CUSTOMER_OFFERS_FEED_PATHS,
  STORE_PACKAGE_CATALOG_PATHS,
  normalizeCustomerMarketplaceOffers,
  resolveCustomerMarketplaceOffers,
  filterCustomerItemsByCategory,
  translateCampaignCategory,
  formatCampaignExpiry,
  unwrapMarketplacePayload,
  getNormalizedCampaignItems,
  performCampaignUssdHandoff,
  launchCampaignAction,
} = campaignModule.exports;

const localizationFixture = () => ({
  title: 'Canonical title',
  summary: 'Canonical summary',
  benefit: 'Canonical benefit',
  validity: 'Canonical validity',
  restrictions: 'Canonical restrictions',
  price: 25,
  currency: 'MZN',
  customer_eligible: true,
  customer_action_enabled: true,
  action_type: 'ussd',
  action_payload: { ussd_code: '*123#' },
  cta_label: 'Canonical action',
  menu_instructions: 'Canonical menu instructions',
  default_locale: 'en',
  localizations: {
    en: {
      title: 'English title',
      summary: 'English summary',
      benefit: 'English benefit',
      validity: 'English validity',
      restrictions: 'English restrictions',
      action_label: 'English action',
      action_instructions: 'English menu instructions',
    },
    'pt-MZ': {
      title: 'Portuguese title',
      summary: 'Portuguese summary',
      benefit: 'Portuguese benefit',
      validity: 'Portuguese validity',
      restrictions: 'Portuguese restrictions',
      customer_action: {
        label: 'Portuguese action',
        menu_instructions: 'Portuguese menu instructions',
      },
    },
  },
});

test('customer localization selects the whole block mapped from the app language', () => {
  const source = localizationFixture();
  const english = applyCustomerLocalization(source, 'en');
  const portuguese = applyCustomerLocalization(source, 'pt');

  assert.deepEqual(
    [english.title, english.summary, english.benefit, english.validity, english.restrictions, english.cta_label, english.menu_instructions],
    ['English title', 'English summary', 'English benefit', 'English validity', 'English restrictions', 'English action', 'English menu instructions'],
  );
  assert.deepEqual(
    [portuguese.title, portuguese.summary, portuguese.benefit, portuguese.validity, portuguese.restrictions, portuguese.cta_label, portuguese.menu_instructions],
    ['Portuguese title', 'Portuguese summary', 'Portuguese benefit', 'Portuguese validity', 'Portuguese restrictions', 'Portuguese action', 'Portuguese menu instructions'],
  );
});

test('customer localization falls back only to a complete declared default block', () => {
  const source = localizationFixture();
  source.localizations['pt-MZ'].summary = '';

  const localized = applyCustomerLocalization(source, 'pt');

  assert.equal(localized.title, 'English title');
  assert.equal(localized.summary, 'English summary');
  assert.equal(localized.benefit, 'English benefit');
});

test('Portuguese customer copy never silently falls back to English or keeps actions enabled', () => {
  const campaign = localizationFixture();
  campaign.localizations = {
    en: {
      title: 'English title', summary: 'English summary', benefit: 'English benefit',
      validity: 'English validity', restrictions: 'English restrictions',
      action_label: 'Continue', action_instructions: 'Dial the menu',
    },
  };
  campaign.default_locale = 'en';

  const localized = applyCustomerLocalization(campaign, 'pt');

  assert.equal(localized.title, 'English title');
  assert.equal(localized.customer_copy_is_fallback, true);
  assert.equal(localized.customer_action_enabled, false);
  assert.equal(localized.action_type, 'none');
  assert.equal(localized.customer_action_unavailable_reason, 'localization_missing');
});

test('USSD actions stay disabled in every app language until CVM supplies complete pt-MZ action copy', () => {
  const campaign = localizationFixture();
  delete campaign.localizations['pt-MZ'];

  const localized = applyCustomerLocalization(campaign, 'en');

  assert.equal(localized.title, 'English title');
  assert.equal(localized.customer_action_enabled, false);
  assert.equal(localized.action_type, 'none');
  assert.equal(localized.customer_action_unavailable_reason, 'localization_missing');
});

test('missing complete requested and default localization keeps the item read-only and explicit', () => {
  const campaign = localizationFixture();
  campaign.localizations = {};

  const localized = applyCustomerLocalization(campaign, 'pt');

  assert.equal(localized.customer_copy_is_fallback, true);
  assert.equal(localized.customer_action_enabled, false);
  assert.equal(localized.customer_action_unavailable_reason, 'localization_missing');
});

test('customer localization leaves canonical copy intact when requested and default blocks are incomplete', () => {
  const source = localizationFixture();
  source.localizations['pt-MZ'].benefit = '';
  source.localizations.en.action_instructions = '';

  const localized = applyCustomerLocalization(source, 'pt');

  assert.equal(localized.title, 'Canonical title');
  assert.equal(localized.summary, 'Canonical summary');
  assert.equal(localized.benefit, 'Canonical benefit');
  assert.equal(localized.validity, 'Canonical validity');
  assert.equal(localized.cta_label, 'Canonical action');
  assert.equal(localized.menu_instructions, 'Canonical menu instructions');
});

test('customer localization never changes canonical commercial or action fields', () => {
  const source = localizationFixture();
  const localized = applyCustomerLocalization(source, 'pt');

  assert.equal(localized.price, 25);
  assert.equal(localized.currency, 'MZN');
  assert.equal(localized.customer_eligible, true);
  assert.equal(localized.customer_action_enabled, true);
  assert.equal(localized.action_type, 'ussd');
  assert.equal(localized.action_payload.ussd_code, '*123#');
});

test('campaign and offer normalizers preserve CVM locale metadata for screen-time selection', () => {
  const localizations = localizationFixture().localizations;
  const campaign = normalizeCampaignItem({
    id: 101,
    title: 'Canonical title',
    summary: 'Canonical summary',
    benefit: 'Canonical benefit',
    validity: 'Canonical validity',
    status: 'active',
    visible_to_mobile: true,
    default_locale: 'en',
    localizations,
  });
  const offer = normalizeCustomerOfferForDisplay({
    id: 102,
    title: 'Canonical title',
    description: 'Canonical summary',
    benefit: 'Canonical benefit',
    validity: 'Canonical validity',
    price: 25,
    currency: 'MZN',
    status: 'active',
    visible_to_mobile: true,
    customer_eligible: true,
    default_locale: 'en',
    localizations,
  });

  assert.equal(campaign.default_locale, 'en');
  assert.deepEqual(campaign.localizations, localizations);
  assert.equal(offer.default_locale, 'en');
  assert.deepEqual(offer.localizations, localizations);
});

test('category filter shows no-results only after every live feed has resolved', () => {
  assert.equal(shouldShowMarketplaceCategoryEmpty('all', [0, 0, 0], ['empty', 'empty', 'empty']), false);
  assert.equal(shouldShowMarketplaceCategoryEmpty('data', [0, 0, 0], ['empty', 'ready', 'empty']), true);
  assert.equal(shouldShowMarketplaceCategoryEmpty('data', [1, 0, 0], ['ready', 'empty', 'empty']), false);
  assert.equal(shouldShowMarketplaceCategoryEmpty('data', [0, 0, 0], ['loading', 'ready', 'empty']), false);
  assert.equal(shouldShowMarketplaceCategoryEmpty('data', [0, 0, 0], ['error', 'ready', 'empty']), false);
});

test('Marketplace hides sections excluded by a category filter and offers a view-all recovery', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(source, /categoryEmpty/);
  assert.match(source, /onPress=\{\(\) => setActiveCategory\('all'\)\}/);
  assert.match(source, /filteredPackages\.length > 0/);
});

test('Marketplace provides a direct jump to the CVM package catalogue', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(source, /browsePackages/);
  assert.match(source, /marketplaceScrollRef\.current\?\.scrollTo/);
  assert.match(source, /onLayout=\{\(event\) => setPackageSectionY/);
});

test('Marketplace offer cards expose the CVM-approved USSD CTA', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(source, /product\.customer_action_enabled\s*\n?\s*\? \(product\.cta_label \|\| t\('campaign\.continueViaTmcel'/);
  assert.match(source, /actionLabel: product\.customer_action_enabled/);
});

test('Marketplace shows an explicit empty state at the package jump target', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  assert.match(source, /packageFeedState === 'empty'[\s\S]*packagesEmpty/);
  assert.match(translations, /packagesEmpty:\s*'No public Tmcel packages are available right now\.'/);
  assert.match(translations, /packagesEmpty:\s*'Não há pacotes públicos da Tmcel disponíveis neste momento\.'/);
});

test('Marketplace announces campaign and offer load errors to assistive technology', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(source, /feedStates\.campaigns === 'error' \? \(\s*<View accessibilityRole="alert"/s);
  assert.match(source, /feedStates\.offers === 'error' \? \(\s*<View accessibilityRole="alert"/s);
});

test('campaign details modal supports Android Back and scalable body copy', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/components/CampaignDetailModal.tsx'), 'utf8');
  assert.match(source, /<Modal visible=\{visible\}[^>]*onRequestClose=\{onClose\}/);
  assert.match(source, /<View accessibilityViewIsModal/);
  assert.doesNotMatch(source, /lineHeight: ss\(/);
});

test('Home distinguishes an empty saved-campaign filter from an empty live feed', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  assert.match(source, /campaignFilter === 'saved'[\s\S]*campaignSavedEmpty/);
});

test('Home keeps cached campaign and offer cards read-only during refresh and errors', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  assert.match(source, /makeCustomerItemsReadOnly\(normalizedCampaigns\)/);
  assert.match(source, /shouldTreatCustomerFeedAsStale\(\s*Boolean\(campaignResponse\), isCampaignsFetching, Boolean\(campaignError\),?\s*\)/);
  assert.match(source, /makeCustomerItemsReadOnly\(normalizedOffers\)/);
  assert.match(source, /shouldTreatCustomerFeedAsStale\(\s*Boolean\(marketplaceResponse\), isMarketplaceFetching, Boolean\(marketplaceError\),?\s*\)/);
  assert.match(source, /visibleCampaigns/);
});

test('Home refreshes customer feeds on focus and app resume', () => {
  const home = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  assert.match(home, /useFocusEffect\(useCallback\(/);
  assert.match(home, /if \(resumed && isFocused\) refreshCustomerFeeds\(\)/);
  assert.match(home, /void refetchCampaigns\(\)/);
  assert.match(home, /void refetchMarketplace\(\)/);
});

test('missing customer identity is not replaced with a fabricated name or balance', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  assert.match(apiSource, /first_name: profile\.first_name \?\? profile\.firstName \?\? null/);
  assert.match(apiSource, /airtime: profile\?\.balances\?\.airtime \?\? legacyBalances\?\.airtime \?\? null/);
  assert.doesNotMatch(apiSource, /first_name: profile\.first_name \?\? profile\.firstName \?\? 'Customer'/);
  const homeNormalizer = apiSource.slice(apiSource.indexOf('const normalizeHomeData'), apiSource.indexOf('const normalizeGamesData'));
  assert.match(homeNormalizer, /normalizeCustomerOffers\(toArray\(source\.offers\)\)/);
  assert.doesNotMatch(homeNormalizer, /index \+ 1|'Offer'|'General'|normalizeCurrencyAmount\(offer\?\.price\)/);
});

test('offer normalizers do not invent a category when CVM omits it', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  const offerNormalizers = apiSource.slice(
    apiSource.indexOf('const normalizeOffersData'),
    apiSource.indexOf('const normalizeBundlesData'),
  );

  assert.match(offerNormalizers, /category: offer\?\.category/);
  assert.doesNotMatch(offerNormalizers, /category: offer\?\.category \?\? 'General'/);
  assert.doesNotMatch(offerNormalizers, /index \+ 1|'Offer'/);
  assert.match(offerNormalizers, /\.filter\(\(offer: any\) => Boolean\(offer\?\.id\)/);
});

test('Account does not invent a customer name or loyalty tier', () => {
  const accountSource = fs.readFileSync(path.join(__dirname, '../src/screens/AccountScreen.tsx'), 'utf8');
  assert.doesNotMatch(accountSource, /profile\.first_name \|\| 'Tmcel'/);
  assert.doesNotMatch(accountSource, /profile\.last_name \|\| 'Customer'/);
  assert.doesNotMatch(accountSource, /loyalty\.current_tier \|\| 'BRONZE'/);
});

test('campaign cards expose separate accessible details and bookmark controls', () => {
  const homeSource = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  const campaignCards = homeSource.slice(homeSource.indexOf('visibleCampaigns.map'), homeSource.indexOf('Only render the Home marketplace shelf'));
  assert.match(campaignCards, /accessibilityRole="button"/);
  assert.match(campaignCards, /accessibilityLabel=\{`\$\{t\('campaign\.viewDetails'[\s\S]*campaign\.title/);
  assert.doesNotMatch(campaignCards, /event\?\.stopPropagation/);
});

test('campaign cards show CVM price and validity only when supplied', () => {
  const card = fs.readFileSync(path.join(__dirname, '../src/components/CampaignCard.tsx'), 'utf8');
  assert.match(card, /campaign\.price !== undefined && campaign\.price !== null && campaign\.currency/);
  assert.match(card, /formatOfferPrice\(campaign\.price, campaign\.currency, language\)/);
  assert.match(card, /campaign\.validity \?/);
});

test('display-only campaign cards clearly label browse-only status and unknown eligibility', () => {
  const card = fs.readFileSync(path.join(__dirname, '../src/components/CampaignCard.tsx'), 'utf8');
  const detail = fs.readFileSync(path.join(__dirname, '../src/components/CampaignDetailModal.tsx'), 'utf8');
  const marketplace = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(card, /campaign\.display_only[\s\S]*marketplace\.informationOnly/);
  assert.match(card, /campaign\.customer_eligible === null[\s\S]*campaign\.eligibilityMayApply/);
  assert.match(detail, /campaign\.display_only && campaign\.item_kind !== 'offer'[\s\S]*marketplace\.informationOnly/);
  assert.match(marketplace, /product\.display_only \?\s*\([\s\S]*?campaign\.eligibilityMayApply/);
});

test('campaign customer terms and expiry retain a readable minimum size', () => {
  const card = fs.readFileSync(path.join(__dirname, '../src/components/CampaignCard.tsx'), 'utf8');
  assert.match(card, /fontSize: Math\.max\(14, ss\(14\)\), color: Colors\.on_surface_variant, marginBottom: ss\(12\), lineHeight: Math\.max\(20, ss\(20\)\)/);
  assert.match(card, /fontSize: Math\.max\(14, ss\(14\)\), color: Colors\.primary, marginBottom: ss\(12\), fontWeight: '700', lineHeight: Math\.max\(20, ss\(20\)\)/);
  assert.match(card, /fontSize: Math\.max\(14, ss\(14\)\), color: Colors\.on_surface_variant/);
});

test('shared buttons expose their role and disabled state to assistive technology', () => {
  const primitives = fs.readFileSync(path.join(__dirname, '../src/components/Primitives.tsx'), 'utf8');
  assert.match(primitives, /<Pressable\s+accessibilityRole="button"\s+accessibilityState=\{\{ disabled: Boolean\(disabled\) \}\}/);
});

test('search category controls expose selection and minimum touch size', () => {
  const homeSource = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  const searchCategories = homeSource.slice(homeSource.indexOf('offerCategoryOptions.map', homeSource.indexOf('Search Modal')),
    homeSource.indexOf('<TextInput', homeSource.indexOf('Search Modal')));
  assert.match(searchCategories, /accessibilityState=\{\{ selected: activeCategory === cat\.key \}\}/);
  assert.match(searchCategories, /minHeight: 48/);
});

test('marketplace offer cards show source validity and explicit eligibility', () => {
  const marketplaceSource = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const offerCards = marketplaceSource.slice(marketplaceSource.indexOf('filteredOffers.map'), marketplaceSource.indexOf('The public catalogue'));
  assert.match(offerCards, /product\.validity/);
  assert.match(offerCards, /product\.customer_eligible/);
});

test('airtime presets render only prices returned by the bundle API', () => {
  const modalSource = fs.readFileSync(path.join(__dirname, '../src/components/BuyAirtimeModal.tsx'), 'utf8');
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  const bundleNormalizer = apiSource.slice(apiSource.indexOf('const normalizeBundlesData'), apiSource.indexOf('const normalizeUsageData'));
  assert.match(modalSource, /const presets = bundles\s*\.filter/);
  assert.doesNotMatch(modalSource, /\[20, 50, 100, 200, 500\]/);
  assert.doesNotMatch(bundleNormalizer, /'Tmcel Bundle'|'bundle-'/);
});

test('notification and transaction feeds do not synthesize customer records', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  const notifications = apiSource.slice(apiSource.indexOf('const normalizeNotificationsData'), apiSource.indexOf('const normalizeEndpointData'));
  const transactions = apiSource.slice(apiSource.indexOf('const normalizeTransactionsData'), apiSource.indexOf('const normalizeOffersData'));
  assert.doesNotMatch(notifications, /notif-\$\{|\?\? 'Notification'|new Date\(\)/);
  assert.match(notifications, /\.filter\(/);
  assert.doesNotMatch(transactions, /tx-\$\{|\?\? 'Transaction'|new Date\(\)/);
  assert.match(transactions, /\.filter\(/);
});

test('USSD action labels use localized UI copy when CVM omits a label', () => {
  const campaignSource = fs.readFileSync(path.join(__dirname, '../src/services/campaigns.ts'), 'utf8');
  const i18nSource = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  assert.doesNotMatch(campaignSource, /safeText\(item\?\.cta_label \?\? customerAction\.label, 'Continue via Tmcel'\)/);
  assert.match(i18nSource, /continueViaTmcel: 'Continue via Tmcel'/);
  assert.match(i18nSource, /continueViaTmcel: 'Continuar via Tmcel'/);
});

test('Marketplace wires campaign bookmarks to persisted local favorite state', () => {
  const marketplaceSource = fs.readFileSync(
    path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'),
    'utf8',
  );

  assert.match(marketplaceSource, /loadCampaignFavorites/);
  assert.match(marketplaceSource, /saveCampaignFavorites/);
  const cardStart = marketplaceSource.indexOf('<CampaignCard');
  const cardEnd = marketplaceSource.indexOf('/>', cardStart);
  assert.notEqual(cardStart, -1, 'Marketplace renders its campaign card component');
  assert.notEqual(cardEnd, -1, 'Marketplace closes the campaign card element');

  const campaignCardProps = marketplaceSource.slice(cardStart, cardEnd);
  assert.match(campaignCardProps, /saved:\s*campaignFavorites\[campaign\.id\]\s*\?\?\s*campaign\.saved/);
  assert.match(campaignCardProps, /onToggleSave\s*=/);
  assert.match(marketplaceSource, /onToggleSave\s*=\s*\{[^}]*toggleCampaignFavorite\(campaign\)/);
});

test('campaign feed state prioritizes a connection error over stale cached items', () => {
  assert.equal(getCampaignFeedState({ isFetching: false, isError: true, itemCount: 2 }), 'error');
  assert.equal(getCampaignFeedState({ isFetching: false, isError: true, hasCachedData: true, itemCount: 2 }), 'stale');
  assert.equal(getCampaignFeedState({ isFetching: true, isError: false, hasCachedData: true, itemCount: 2 }), 'stale');
  assert.equal(getCampaignFeedState({ isFetching: true, isError: false, itemCount: 0 }), 'loading');
  assert.equal(getCampaignFeedState({ isFetching: false, isError: false, itemCount: 0 }), 'empty');
  assert.equal(getCampaignFeedState({ isFetching: false, isError: false, itemCount: 2 }), 'ready');
});

test('stale customer items retain display terms but cannot start an activation action', () => {
  const stale = makeCustomerItemsReadOnly([{
    id: 'offer-1', title: 'Source offer', customer_action_enabled: true,
    action_type: 'ussd', action_payload: { ussd: '*123#' },
    customer_action: { enabled: true, payload: { ussd: '*123#' } },
    is_purchasable: true, purchase_package_ref: 'pkg-1', purchase_amount: 10,
  }]);

  assert.equal(stale[0].title, 'Source offer');
  assert.equal(stale[0].customer_action_enabled, false);
  assert.equal(stale[0].action_type, 'none');
  assert.deepEqual(stale[0].action_payload, {});
  assert.equal(stale[0].customer_action, undefined);
  assert.equal(stale[0].is_purchasable, false);
  assert.equal(stale[0].purchase_package_ref, undefined);
});

test('selected campaign actions are revalidated against the current feed and freshness', () => {
  const selected = {
    id: '91', item_kind: 'campaign', title: 'Old title', customer_action_enabled: true,
    action_type: 'ussd', action_payload: { ussd_code: '*123#' },
  };
  const current = { ...selected, title: 'Current title' };

  assert.equal(resolveCurrentCustomerActionItem(selected, [current], false), current);
  const stale = resolveCurrentCustomerActionItem(selected, [current], true);
  assert.equal(stale.customer_action_enabled, false);
  assert.equal(stale.customer_action_unavailable_reason, 'stale');
  const removed = resolveCurrentCustomerActionItem(selected, [], false);
  assert.equal(removed.customer_action_enabled, false);
  assert.equal(removed.customer_action_unavailable_reason, 'removed');
  const modal = fs.readFileSync(path.join(__dirname, '../src/components/CampaignDetailModal.tsx'), 'utf8');
  assert.match(modal, /customer_action_unavailable_reason/);
});

test('malformed successful campaign and package payloads are not normalized as empty feeds', () => {
  assert.throws(() => normalizeCampaignFeed({ data: {} }), /campaigns.*array/i);
  assert.throws(() => normalizeCustomerBundleCatalog({ data: { services: [] } }), /packages.*array/i);
  assert.deepEqual(normalizeCampaignFeed({ data: { campaigns: [] } }).campaigns, []);
  assert.deepEqual(normalizeCustomerBundleCatalog({ data: { packages: [] } }), []);
});

test('cached customer items stay read-only for the entire retry and re-enable only after success', () => {
  assert.equal(shouldTreatCustomerFeedAsStale(true, true, false), true);
  assert.equal(shouldTreatCustomerFeedAsStale(true, false, true), true);
  assert.equal(shouldTreatCustomerFeedAsStale(true, false, false), false);
  assert.equal(shouldTreatCustomerFeedAsStale(false, true, false), false);
});

test('Marketplace renders cached feeds as stale and read-only after a refresh error', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(source, /campaignHasCachedData:\s*Boolean\(campaignFeed\)/);
  assert.match(source, /offersHaveCachedData:\s*Boolean\(marketplaceData\)/);
  assert.match(source, /makeCustomerItemsReadOnly/);
  assert.match(source, /marketplace\.staleReadOnly/);
});

test('marketplace reports campaign loading and failure independently of offer success', () => {
  assert.deepEqual(
    getMarketplaceFeedStates({
      campaignIsFetching: false,
      campaignIsError: true,
      campaignCount: 0,
      offersAreFetching: false,
      offersHaveError: false,
      offerCount: 2,
    }),
    { campaigns: 'error', offers: 'ready' },
  );
  assert.deepEqual(
    getMarketplaceFeedStates({
      campaignIsFetching: true,
      campaignIsError: false,
      campaignCount: 0,
      offersAreFetching: false,
      offersHaveError: false,
      offerCount: 1,
    }),
    { campaigns: 'loading', offers: 'ready' },
  );
});

test('customer campaign and offer feeds use only the canonical CVM mobile endpoints', () => {
  assert.deepEqual(CUSTOMER_CAMPAIGNS_FEED_PATHS, ['/api/v1/mobile/v1/campaigns']);
  assert.deepEqual(CUSTOMER_OFFERS_FEED_PATHS, ['/api/v1/mobile/v1/offers']);
  assert.deepEqual(STORE_PACKAGE_CATALOG_PATHS, ['/api/v1/mobile/v1/catalog/packages']);
});

test('marketplace offer normalization reads only the shared CVM offers feed', () => {
  const payload = {
    data: {
      offers: [
        { id: 15, title: 'CVM Data Bundle', description: 'High-speed data for 1 day', benefit: '2GB data', validity: '1 day', status: 'active', is_active: true, visible_to_mobile: true, customer_eligible: true, currency: 'MZN', price: 20 },
        { id: 16, title: 'Expired Bundle', status: 'expired', is_active: false, visible_to_mobile: true, customer_eligible: true, price: 10 },
      ],
    },
  };
  const fromHome = normalizeCustomerMarketplaceOffers(payload);
  const fromMarketplace = normalizeCustomerMarketplaceOffers(payload);

  assert.deepEqual(fromHome, fromMarketplace);
  assert.deepEqual(fromHome.map(({ id, title }) => ({ id, title })), [{ id: '15', title: 'CVM Data Bundle' }]);
});

test('customer offer cards require a stable CVM identifier', () => {
  const items = normalizeCustomerMarketplaceOffers({
    data: { offers: [
      { title: 'Unstable offer', description: 'Terms', benefit: '1GB', validity: '1 day', price: 10, currency: 'MZN', status: 'active', is_active: true, visible_to_mobile: true },
      { id: 27, title: 'Stable offer', description: 'Terms', benefit: '1GB', validity: '1 day', price: 10, currency: 'MZN', status: 'active', is_active: true, visible_to_mobile: true },
    ] },
  });
  assert.deepEqual(items.map((item) => item.id), ['27']);
});

test('Store package catalog keeps only explicit active, visible, eligible CVM packages', () => {
  const packages = normalizeCustomerBundleCatalog({
    data: {
      packages: [
        {
          id: 'tmcel:netgiro:daily:5',
          offer_id: 41,
          package_ref: 'tmcel:netgiro:daily:5',
          title: 'NetGiro Daily',
          description: 'Daily mobile data package',
          benefit: '190 MB',
          validity: '1 day',
          price: 5,
          currency: 'MZN',
          status: 'active',
          visible_to_mobile: true,
          customer_eligible: true,
          category: 'data',
          customer_action: {
            type: 'ussd',
            enabled: true,
            customer_safe: true,
            label: 'Continue via USSD',
            payload: { ussd_code: '*123#', menu_instructions: 'Choose NetGiro, then select the package.' },
          },
        },
        {
          id: 42,
          title: 'Scheduled bundle',
          description: 'Not available yet',
          benefit: '1 GB',
          validity: '1 day',
          price: 10,
          currency: 'MZN',
          status: 'scheduled',
          visible_to_mobile: true,
          customer_eligible: true,
        },
        {
          id: 43,
          title: 'Internal bundle',
          description: 'Internal only',
          benefit: '2 GB',
          validity: '7 days',
          price: 50,
          currency: 'MZN',
          status: 'active',
          visible_to_mobile: false,
          customer_eligible: true,
        },
        {
          id: 44,
          title: 'Unapproved bundle',
          description: 'Activation instructions not approved',
          benefit: '3 GB',
          validity: '15 days',
          price: 80,
          currency: 'MZN',
          status: 'active',
          visible_to_mobile: true,
          customer_eligible: false,
        },
        {
          id: 45,
          offer_id: 45,
          package_ref: 'tmcel:restricted:unknown-eligibility',
          title: 'Eligibility not supplied',
          description: 'Audience must be confirmed',
          benefit: '1 GB',
          validity: '1 day',
          price: 20,
          currency: 'MZN',
          status: 'active',
          visible_to_mobile: true,
        },
      ],
    },
  });

  assert.deepEqual(packages.map(({ id, title, package_ref }) => ({ id, title, package_ref })), [
    { id: '41', title: 'NetGiro Daily', package_ref: 'tmcel:netgiro:daily:5' },
  ]);
  assert.equal(packages[0].customer_action_enabled, true);
  assert.equal(packages[0].action_payload.ussd_code, '*123#');
  assert.equal(packages[0].item_kind, 'offer');
});

test('Store keeps and displays the CVM activation window when present', () => {
  const [happyHour] = normalizeCustomerBundleCatalog({
    packages: [{
      id: 47,
      offer_id: 47,
      package_ref: 'tmcel:netgiro:happy-hour:daily-50',
      title: 'NetGiro Happy Hour',
      description: 'Night-time data package',
      benefit: '2,000 MB',
      validity: '1 day',
      price: 50,
      currency: 'MZN',
      status: 'active',
      is_active: true,
      visible_to_mobile: true,
      eligibility: { is_eligible: true, status: 'eligible' },
      customer_display: {
        title: 'NetGiro Happy Hour',
        summary: 'Night-time data package',
        benefit: '2,000 MB',
        validity: '1 day',
        price: 50,
        currency: 'MZN',
        time_window: '18:00-06:00',
      },
    }],
  });
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');

  assert.equal(happyHour.time_window, '18:00-06:00');
  assert.match(screen, /product\.time_window/);
  assert.match(screen, /marketplace\.timeWindow/);
});

test('time-window copy discloses missing purpose and timezone in both customer languages', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  assert.match(source, /timeWindow: 'Tmcel time window \(purpose and timezone not specified\)'/);
  assert.match(source, /timeWindow: 'Período indicado pela Tmcel \(finalidade e fuso horário não indicados\)'/);
});

test('campaign details preserve the time-window limitation and responsive footer wraps', () => {
  const modal = fs.readFileSync(path.join(__dirname, '../src/components/CampaignDetailModal.tsx'), 'utf8');
  const card = fs.readFileSync(path.join(__dirname, '../src/components/CampaignCard.tsx'), 'utf8');
  assert.match(modal, /campaign\.time_window/);
  assert.match(modal, /marketplace\.timeWindow/);
  assert.match(card, /flexWrap: 'wrap'/);
});

test('Store packages without stable identifiers are hidden and activation is never inferred', () => {
  const packages = normalizeCustomerBundleCatalog({
    packages: [
      { title: 'No ID', package_ref: 'a', description: 'Details', benefit: '1 GB', validity: '1 day', price: 5, currency: 'MZN', status: 'active', visible_to_mobile: true, customer_eligible: true },
      { id: 8, title: 'No package ref', description: 'Details', benefit: '1 GB', validity: '1 day', price: 5, currency: 'MZN', status: 'active', visible_to_mobile: true, customer_eligible: true },
      { id: 9, package_ref: 'explicit-no-action', title: 'No inferred action', description: 'Details', benefit: '1 GB', validity: '1 day', price: 5, currency: 'MZN', status: 'active', visible_to_mobile: true, customer_eligible: true },
    ],
  });

  assert.deepEqual(packages.map(({ id }) => id), ['9']);
  assert.equal(packages[0].customer_action_enabled, false);
  assert.equal(packages[0].action_type, 'none');
});

test('information-only service normalization is separate and rejects any enabled action', () => {
  const payload = {
    data: {
      services: [
        {
          id: 'tmcel:tomala:credit-transfer', category: 'credit_transfer', status: 'information_only', title: 'Tomalá',
          summary: 'Share available credit with another customer.', amount_currency: 'MZN', visible_to_mobile: true,
          limits: { minimum_per_transfer: 1, maximum_per_transfer: 100, maximum_per_day: 500, maximum_per_month: 1500 },
          channel_instructions: [
            { channel: 'USSD', instruction: 'Dial *123# and choose Tomalá.' },
            { channel: 'SMS', instruction: 'Send SMS: 333 <recipient number> <credit amount> to 082.' },
          ],
          debit_note: 'Transfers are deducted from the sender’s main credit.',
          localizations: {
            'pt-MZ': {
              title: 'Tomalá',
              category_label: 'Transferência de crédito',
              summary: 'O Tomalá é um serviço que lhe permite enviar parte do seu crédito para quem não tenha.',
              channel_instructions: [
                { channel: 'USSD', instruction: 'Digite no seu telemóvel *123# e escolha a opção Tomalá.' },
                { channel: 'SMS', instruction: 'No celular escreva separando com espaço cada item da mensagem, com o seguinte formato: 333 <número do destinatário> <valor do crédito> e envie para o número 082.' },
              ],
              debit_note: 'Todas as transferências serão descontadas no crédito principal de quem partilha.',
            },
          },
          actions: { purchase: false, transfer: false, sms: false, ussd: false },
          price: 1,
        },
        {
          id: 'tmcel:unsafe', category: 'credit_transfer', status: 'information_only', title: 'Unsafe action', summary: 'Must not show.',
          visible_to_mobile: true, amount_currency: 'MZN', limits: { minimum_per_transfer: 1, maximum_per_transfer: 100, maximum_per_day: 500, maximum_per_month: 1500 },
          channel_instructions: [
            { channel: 'USSD', instruction: 'Instructions' },
            { channel: 'SMS', instruction: 'Instructions' },
          ], debit_note: 'Note',
          actions: { purchase: true, transfer: false, sms: false, ussd: false },
        },
      ],
    },
  };
  const services = normalizeInformationOnlyServices(payload);
  assert.equal(services.length, 1);
  assert.equal(services[0].localizations['pt-MZ'].channel_instructions.sms,
    'No celular escreva separando com espaço cada item da mensagem, com o seguinte formato: 333 <número do destinatário> <valor do crédito> e envie para o número 082.');
  assert.equal(services[0].title, 'Tomalá');
  assert.equal(services[0].id, 'tmcel:tomala:credit-transfer');
  assert.deepEqual(services[0].limits, { per_transfer_min: 1, per_transfer_max: 100, daily_max: 500, monthly_max: 1500 });
  assert.deepEqual(services[0].actions, { purchase: false, transfer: false, sms: false, ussd: false });
  assert.equal(services[0].channel_instructions.ussd, 'Dial *123# and choose Tomalá.');
  assert.equal(services[0].channel_instructions.sms, 'Send SMS: 333 <recipient number> <credit amount> to 082.');
  assert.equal(services[0].localizations['pt-MZ'].category_label, 'Transferência de crédito');
  assert.match(services[0].localizations['pt-MZ'].channel_instructions.sms, /<número do destinatário>/);
  assert.equal('price' in services[0], false);
  assert.equal('customer_action_enabled' in services[0], false);
  assert.throws(() => normalizeCustomerBundleCatalog(payload), /packages.*array/i);
  assert.deepEqual(normalizeInformationOnlyServices({ services: [{ ...payload.data.services[0], status: 'active' }] }), []);
  assert.deepEqual(normalizeInformationOnlyServices({ services: [{ ...payload.data.services[0], visible_to_mobile: false }] }), []);
  assert.deepEqual(normalizeInformationOnlyServices({ services: [{ ...payload.data.services[0], actions: {} }] }), []);
  assert.deepEqual(normalizeInformationOnlyServices({ services: [{ ...payload.data.services[0], actions: { ...payload.data.services[0].actions, activate: false } }] }), []);
});

test('Marketplace renders information-only service text without action controls and handles its feed states', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /packageCatalogPayload\?\.services/);
  assert.match(screen, /servicesFeedState === 'loading'/);
  assert.match(screen, /servicesFeedState === 'error'/);
  assert.match(screen, /servicesFeedState === 'empty'/);
  assert.match(screen, /serviceCopy\.channel_instructions\.ussd/);
  assert.match(screen, /serviceCopy\.channel_instructions\.sms/);
  assert.match(screen, /serviceCopy\.debit_note/);
  assert.doesNotMatch(screen, /Linking\.openURL\(.*service|handleCampaignCustomerAction\(.*service|onPress=.*service\.channel_instructions/);
  assert.match(screen, /t\('marketplace\.informationOnly'/);
});

test('Marketplace keeps customer-facing package and service details at readable minimum size', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /const readableDetailTextSize = \(baseSize: number\) => Math\.max\(14, ss\(baseSize\)\)/);
  assert.match(screen, /fontSize: readableDetailTextSize\(14\)[\s\S]{0,180}product\.benefit/);
  assert.match(screen, /readableDetailTextSize\(14\), lineHeight: readableDetailTextSize\(20\)[\s\S]{0,180}serviceCopy\.channel_instructions\.ussd/);
  assert.match(screen, /readableDetailTextSize\(14\), lineHeight: readableDetailTextSize\(20\)[\s\S]{0,180}serviceCopy\.channel_instructions\.sms/);
});

test('Marketplace offer cards show CVM-provided benefit before opening details', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const offerCard = screen.slice(screen.indexOf('{filteredOffers.map'), screen.indexOf('{/* The public catalogue'));
  assert.match(offerCard, /className="font-body text-on-surface-variant mb-sm">\s*\{product\.benefit\}/);
  assert.match(offerCard, /formatOfferPrice\(product\.price, product\.currency, language\)/);
});

test('Marketplace offer cards use a single column on phone widths and a consistent icon', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /const cardWidth = width <= 640/);
  assert.match(screen, /<Tag size=\{rs\(18\)\}/);
  assert.doesNotMatch(screen, /🎁/);
});

test('Marketplace campaign, offer, and package loading states expose progress semantics', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /accessibilityRole="progressbar" accessibilityLabel=\{t\('marketplace\.campaignsLoading'/);
  assert.match(screen, /accessibilityRole="progressbar" accessibilityLabel=\{t\('marketplace\.offersLoading'/);
  assert.match(screen, /accessibilityRole="progressbar" accessibilityLabel=\{t\('marketplace\.packagesLoading'/);
});

test('Marketplace screen-reader labels include the same offer value shown visually', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const formatterSource = fs.readFileSync(path.join(__dirname, '../src/services/formatters.ts'), 'utf8');
  const formatterCompiled = typescript.transpileModule(formatterSource, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2020 },
  }).outputText;
  const formatterModule = { exports: {} };
  new Function('require', 'exports', 'module', formatterCompiled)(require, formatterModule.exports, formatterModule);

  assert.match(screen, /buildMarketplaceOfferAccessibilityLabel\(/);
  assert.equal(formatterModule.exports.buildMarketplaceOfferAccessibilityLabel({
    actionLabel: 'View details', title: 'Malta M', benefit: '200 MB and 40 SMS',
    price: 20, currency: 'MZN', validity: '3 days', availabilityWindow: 'Availability window: 18:00-06:00', language: 'en',
  }), 'View details. Malta M. 200 MB and 40 SMS. MZN\u00a020.00. 3 days. Availability window: 18:00-06:00');
});

test('Marketplace service card renders the localized category and customer currency label', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const formatterSource = fs.readFileSync(path.join(__dirname, '../src/services/formatters.ts'), 'utf8');
  const formatterCompiled = typescript.transpileModule(formatterSource, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2020 },
  }).outputText;
  const formatterModule = { exports: {} };
  new Function('require', 'exports', 'module', formatterCompiled)(require, formatterModule.exports, formatterModule);

  assert.match(screen, /serviceCopy\.category_label/);
  assert.match(screen, /formatServiceCurrency\(/);
  assert.equal(formatterModule.exports.formatServiceCurrency(100, 'MZN', 'pt'), '100 MT');
  assert.equal(formatterModule.exports.formatServiceCurrency(100, 'USD', 'pt'), '100 USD');
});

test('Marketplace discloses when information-only service copy uses a language fallback', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(screen, /const localizedServiceCopy = language === 'pt'/);
  assert.match(screen, /serviceCopyIsFallback/);
  assert.match(screen, /marketplace\.translationFallbackInfo/);
});

test('Marketplace Portuguese copy uses standard accents and the promo badge remains legible', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  assert.match(screen, /fontSize: ss\(11\).*product\.promo_badge/);
  assert.match(screen, /fontSize: readableDetailTextSize\(12\)[\s\S]{0,300}t\('marketplace\.informationOnly'/);
  assert.match(translations, /emptyTitle: 'Não há ofertas ativas neste momento'/);
  assert.match(translations, /informationServices: 'Serviços úteis da Tmcel'/);
  assert.match(translations, /perTransfer: 'Por transferência:/);
  assert.match(translations, /smsInstructions: 'Instruções por SMS'/);
  assert.match(translations, /debitNote: 'Informação sobre débito'/);
  assert.match(translations, /unavailable: 'Indisponível'/);
});

test('Marketplace accessibility avoids double font scaling, clipped titles, and low-contrast labels', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const campaignCard = fs.readFileSync(path.join(__dirname, '../src/components/CampaignCard.tsx'), 'utf8');
  const scale = fs.readFileSync(path.join(__dirname, '../src/hooks/useResponsiveScale.ts'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');

  assert.match(scale, /const ss = \(size: number\): number => \{\s*return rs\(size\);\s*\}/);
  assert.doesNotMatch(scale, /PixelRatio\.getFontScale\(\)/);
  assert.match(screen, /cardWidth = width <= 640\s*\?\s*width - spacing\.md \* 2/);
  assert.doesNotMatch(screen, /product\.title[\s\S]{0,80}numberOfLines=\{2\}/);
  assert.match(screen, /accessibilityRole="header"[^>]*>[\s\S]*?marketplace\.title/);
  assert.match(screen, /discountSuffix/);
  assert.match(translations, /discountSuffix: 'de desconto'/);
  assert.doesNotMatch(screen, /text-on-surface-variant mb-lg opacity-70/);
  assert.doesNotMatch(campaignCard, /color: Colors\.on_surface_variant, opacity: 0\.6/);
});

test('Store hides packages when customer eligibility is not explicitly confirmed', () => {
  const packages = normalizeCustomerBundleCatalog({
    packages: [{
      id: 45, offer_id: 45, package_ref: 'tmcel:restricted:unknown-eligibility',
      title: 'Eligibility not supplied', description: 'Audience must be confirmed',
      benefit: '1 GB', validity: '1 day', price: 20, currency: 'MZN',
      status: 'active', visible_to_mobile: true,
    }],
  });
  assert.deepEqual(packages, []);
});

test('Store shows explicitly display-only packages with unknown eligibility and disables every action', () => {
  const packages = normalizeCustomerBundleCatalog({ packages: [
    {
      id: 59, offer_id: 59, package_ref: 'tmcel:malta-m:10', title: 'Malta M 10MT',
      description: 'CVM description', benefit: 'CVM benefits', validity: 'CVM validity',
      price: 10, currency: 'MZN', status: 'display_only', publication_status: 'display_only',
      display_only: true, visible_to_mobile: true,
      eligibility: { status: 'unknown', is_eligible: null },
      customer_action: { type: 'purchase', enabled: true, customer_safe: true, payload: { package_ref: 'tmcel:malta-m:10', amount: 10 } },
      is_purchasable: true, package_ref: 'tmcel:malta-m:10', price: 10,
    },
    {
      id: 61, offer_id: 61, package_ref: 'tmcel:netgiro:50', title: 'NetGiro 50MT',
      description: 'CVM description', benefit: 'CVM benefits', validity: 'CVM validity',
      price: 50, currency: 'MZN', status: 'active', publication_status: 'review_required',
      visible_to_mobile: true, eligibility: { status: 'unknown', is_eligible: null },
    },
    {
      id: 60, offer_id: 60, package_ref: 'tmcel:malta-m:20', title: 'Unmarked package',
      description: 'CVM description', benefit: 'CVM benefits', validity: 'CVM validity',
      price: 20, currency: 'MZN', status: 'active', visible_to_mobile: true,
      eligibility: { status: 'unknown', is_eligible: null },
    },
  ] });

  assert.deepEqual(packages.map((item) => item.id), ['59', '61']);
  assert.equal(packages[0].display_only, true);
  assert.equal(packages[0].customer_eligible, null);
  assert.equal(packages[0].customer_action_enabled, false);
  assert.equal(packages[0].action_type, 'none');
  assert.deepEqual(packages[0].action_payload, {});
  assert.equal(packages[0].is_purchasable, false);
  assert.equal(packages[0].purchase_package_ref, undefined);
});

test('Marketplace shows only one retry panel when the shared catalogue feed fails', () => {
  const screen = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  assert.match(screen, /catalogLoadError/);
  assert.match(screen, /packageFeedState === 'error' \? \(\s*<View accessibilityRole="alert"/s);
  assert.match(screen, /servicesFeedState === 'error' && packageFeedState !== 'error'/);
  assert.match(translations, /catalogLoadError: 'Packages and service information could not be loaded\. Please try again later\.'/);
  assert.match(translations, /catalogLoadError: 'Não foi possível carregar os pacotes e as informações de serviços\. Tente novamente mais tarde\.'/);
});

test('Store package feed is separate from campaign and offer feeds', () => {
  const apiSource = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  const screenSource = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(apiSource, /getStorePackageCatalog:\s*builder\.query/);
  assert.match(apiSource, /STORE_PACKAGE_CATALOG_PATHS/);
  assert.doesNotMatch(apiSource.slice(apiSource.indexOf('getStorePackageCatalog:'), apiSource.indexOf('createCampaignActionAttempt:')), /CUSTOMER_OFFERS_FEED_PATHS|\/api\/shop/);
  assert.match(screenSource, /unwrapMarketplacePayload\(packageCatalog\)/);
  assert.match(screenSource, /Array\.isArray\(packageCatalogPayload\?\.packages\) \? packageCatalogPayload\.packages/);
  assert.doesNotMatch(screenSource, /normalizeCustomerBundleCatalog\(packageCatalog\)/);
});

test('does not treat a workflow type of scheduled as an active campaign', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [{ id: 'scheduled-1', title: 'Future promo', type: 'scheduled' }],
  });

  assert.deepEqual(feed.campaigns, []);
});

test('does not show a campaign without an explicit active lifecycle state', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [{ id: 'retention-1', title: 'Retention campaign', type: 'retention' }],
  });

  assert.deepEqual(feed.campaigns, []);
});

test('recognizes lifecycle state leaked through the legacy category field', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [{ id: 'legacy-scheduled', title: 'Future promo', category: 'scheduled' }],
  });

  assert.deepEqual(feed.campaigns, []);
});

test('does not treat a canonical active status as overriding a scheduled category', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [{ id: 'conflicting-state', status: 'active', category: 'scheduled' }],
  });

  assert.deepEqual(feed.campaigns, []);
});

test('keeps active campaigns and does not expose lifecycle labels as categories', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [
      { id: 'active-1', title: 'Current promo', summary: 'Current customer promotion', benefit: 'Bonus data', status: 'active', type: 'active', visible_to_mobile: true, is_eligible: true },
      { id: 'running-1', title: 'Running promo', summary: 'Current customer promotion', benefit: 'Bonus minutes', status: 'running', type: 'retention', visible_to_mobile: true, is_eligible: true },
    ],
  });

  assert.equal(feed.campaigns.length, 2);
  assert.equal(feed.campaigns[0].category, 'Campaign');
  assert.equal(feed.campaigns[1].category, 'retention');
});

test('keeps explicitly display-only campaigns with unknown eligibility visible and non-actionable', () => {
  const feed = normalizeCampaignFeed({ campaigns: [{
    id: 'campaign-display-only', title: 'Malta M', summary: 'CVM description', benefit: 'CVM benefit',
    status: 'display_only', publication_status: 'display_only', display_only: true,
    visible_to_mobile: true, eligibility: { status: 'unknown', is_eligible: null },
    customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
  }] });

  assert.equal(feed.campaigns.length, 1);
  assert.equal(feed.campaigns[0].display_only, true);
  assert.equal(feed.campaigns[0].customer_eligible, null);
  assert.equal(feed.campaigns[0].customer_action_enabled, false);
  assert.equal(feed.campaigns[0].action_type, 'none');
  assert.deepEqual(feed.campaigns[0].action_payload, {});
});

test('keeps display-only CVM offers visible and strips all activation data', () => {
  const offers = normalizeCustomerMarketplaceOffers({ offers: [{
    id: 'offer-display-only', title: 'Tmcel offer', summary: 'CVM summary', benefit: '2GB',
    validity: '1 day', price: 50, currency: 'MZN', status: 'display_only',
    publication_status: 'display_only', display_only: true, visible_to_mobile: true,
    eligibility: { status: 'unknown', is_eligible: null },
    customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
    is_purchasable: true, purchase_package_ref: 'unsafe-package',
  }] });

  assert.equal(offers.length, 1);
  assert.equal(offers[0].display_only, true);
  assert.equal(offers[0].customer_eligible, null);
  assert.equal(offers[0].customer_action_enabled, false);
  assert.equal(offers[0].action_type, 'none');
  assert.deepEqual(offers[0].action_payload, {});
  assert.equal(offers[0].customer_action, undefined);
});

test('filters non-live and expired offers before normalizing customer cards', () => {
  const offers = normalizeCustomerOffers([
    { id: 'live', title: 'Live data offer', description: 'Data bundle for 1 day', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'running', category: 'data', visible_to_mobile: true, is_eligible: true },
    { id: 'scheduled', title: 'Upcoming offer', status: 'scheduled' },
    { id: 'hidden', title: 'Internal offer', visible_to_mobile: false },
    { id: 'expired', title: 'Expired offer', expires_at: '2020-01-01T00:00:00Z' },
  ]);

  assert.deepEqual(offers.map((offer) => offer.id), ['live']);
  assert.equal(offers[0].title, 'Live data offer');
});

test('rejects offers with conflicting hidden lifecycle markers even when status says active', () => {
  const offers = normalizeCustomerOffers([
    { id: 'scheduled-category', title: 'Hidden scheduled', status: 'active', category: 'scheduled', visible_to_mobile: true, description: 'Terms', benefit: '2GB', validity: '1 day', price: 10, currency: 'MZN' },
    { id: 'internal-category', title: 'Hidden internal', status: 'active', category: 'internal', visible_to_mobile: true, description: 'Terms', benefit: '2GB', validity: '1 day', price: 10, currency: 'MZN' },
    { id: 'test-type', title: 'Hidden test', status: 'active', type: 'test', visible_to_mobile: true, description: 'Terms', benefit: '2GB', validity: '1 day', price: 10, currency: 'MZN' },
    { id: 'live', title: 'Live offer', status: 'active', category: 'data', visible_to_mobile: true, description: 'Terms', benefit: '2GB', validity: '1 day', price: 10, currency: 'MZN' },
  ]);

  assert.deepEqual(offers.map(({ id }) => id), ['live']);
});

test('offer feed selection never renders cached rows after an API error', () => {
  const cachedPayload = { offers: [{
    id: 1,
    title: 'Cached offer',
    status: 'active',
    visible_to_mobile: true,
    description: 'A previously loaded customer offer.',
    benefit: '2GB data',
    validity: '1 day',
    price: 10,
    currency: 'MZN',
  }] };
  assert.deepEqual(resolveCustomerMarketplaceOffers(cachedPayload, true), []);
  assert.equal(resolveCustomerMarketplaceOffers(cachedPayload, false).length, 1);
});

test('offer feed selection treats an absent initial query result as loading, not malformed data', () => {
  assert.deepEqual(resolveCustomerMarketplaceOffers(undefined), []);
});

test('offer category filtering uses a stable all key independent of translated labels', () => {
  const offers = [{ category: 'Data' }, { category: 'Voice' }];
  assert.deepEqual(filterCustomerItemsByCategory(offers, 'all'), offers);
  assert.deepEqual(filterCustomerItemsByCategory(offers, 'data'), [offers[0]]);
});

test('campaign categories use localized customer labels with safe fallbacks', () => {
  const translations = fs.readFileSync(path.join(__dirname, '../src/services/i18n.tsx'), 'utf8');
  const translate = (key, fallback) => ({
    'campaign.categories.data': 'Dados',
    'campaign.categories.credit_transfer': 'Transferência de crédito',
  })[key] || fallback;
  assert.equal(translateCampaignCategory('Data', translate), 'Dados');
  assert.equal(translateCampaignCategory('credit_transfer', translate), 'Transferência de crédito');
  assert.equal(translateCampaignCategory('Campaign type X', translate), 'Other');
  assert.match(translations, /credit_transfer:\s*'Credit transfer'/);
  assert.match(translations, /credit_transfer:\s*'Transferência de crédito'/);
});

test('unknown API category identifiers are not shown to customers', () => {
  const label = translateCampaignCategory('new_bundle_type', (key, fallback) =>
    key === 'campaign.categories.other' ? 'Outros' : fallback,
  );
  assert.equal(label, 'Outros');
});

test('campaign expiry formatting follows the selected app language and Mozambique timezone', () => {
  const instant = '2026-12-31T23:30:00Z';
  const english = formatCampaignExpiry(instant, 'en');
  const portuguese = formatCampaignExpiry(instant, 'pt');
  assert.match(english, /2027/);
  assert.match(portuguese, /2027/);
  assert.notEqual(english, portuguese);
  assert.equal(formatCampaignExpiry('not-a-date', 'pt'), '');
});

test('rejects active offers without explicit title or customer terms', () => {
  const offers = normalizeCustomerOffers([
    { id: 'missing-title', status: 'active', is_active: true, visible_to_mobile: true, description: 'Valid terms', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN' },
    { id: 'missing-summary', title: 'Unnamed details', status: 'active', is_active: true, visible_to_mobile: true, benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN' },
    { id: 'missing-benefit', title: 'Incomplete offer', description: 'A data offer', status: 'active', is_active: true, visible_to_mobile: true, validity: '1 day', price: 20, currency: 'MZN' },
    { id: 'missing-currency', title: 'Unpriced unit', description: 'A data offer', benefit: '2GB data', validity: '1 day', price: 20, status: 'active', is_active: true, visible_to_mobile: true },
    { id: 'complete', title: '2GB Data', description: 'High-speed data bundle', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'active', is_active: true, visible_to_mobile: true },
  ]);

  assert.deepEqual(offers.map((offer) => offer.id), ['complete']);
  const [displayOffer] = normalizeCustomerMarketplaceOffers({ offers });
  assert.equal(displayOffer.title, '2GB Data');
  assert.equal(displayOffer.description, 'High-speed data bundle');
});

test('rejects active campaigns without explicit customer-facing title and terms', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [
      { id: 'missing-title', status: 'active', visible_to_mobile: true, summary: 'A current offer', benefit: 'More data' },
      { id: 'missing-terms', title: 'Current promotion', status: 'active', visible_to_mobile: true },
      { id: 'complete', customer_title: 'Malta M', status: 'active', visible_to_mobile: true, customer_display: { summary: 'Affordable all-network bundle', benefit: '32 minutes and 40 SMS', validity: '1 day' } },
    ],
  });

  assert.deepEqual(feed.campaigns.map((campaign) => campaign.id), ['complete']);
  assert.equal(feed.campaigns[0].title, 'Malta M');
});

test('balance resolver requires a fresh authoritative carrier snapshot and never substitutes profile values', () => {
  const balanceSource = fs.readFileSync(path.join(__dirname, '../src/services/balances.ts'), 'utf8');
  const balanceCompiled = typescript.transpileModule(balanceSource, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2020,
    },
  }).outputText;
  const balanceModule = { exports: {} };
  let alertButtons;
  let openedUssd;
  const balanceRequire = (moduleName) => moduleName === 'react-native'
    ? {
        Alert: { alert(_title, _message, buttons) { alertButtons = buttons; } },
        Linking: { openURL: async (url) => { openedUssd = url; } },
      }
    : require(moduleName);
  new Function('require', 'exports', 'module', balanceCompiled)(balanceRequire, balanceModule.exports, balanceModule);
  const { getAuthoritativeAirtimeBalance, getAuthoritativeDataBalance, requestTmcelSelfServiceMenu } = balanceModule.exports;
  const asOf = new Date().toISOString();

  assert.equal(getAuthoritativeAirtimeBalance(undefined), null);
  assert.equal(getAuthoritativeAirtimeBalance({ data: { airtimeBalance: '' } }), null);
  assert.equal(getAuthoritativeAirtimeBalance({ data: { airtime_balance: 'unknown' } }), null);
  assert.equal(getAuthoritativeAirtimeBalance({ data: { airtimeBalance: '142.50' } }), null);
  assert.equal(getAuthoritativeAirtimeBalance({ airtime_balance: 20 }), null);
  assert.equal(getAuthoritativeAirtimeBalance({ data: { airtimeBalance: '142.50', authoritative: true, as_of: asOf } }), 142.5);
  assert.equal(getAuthoritativeAirtimeBalance({ data: { airtimeBalance: '142.50', authoritative: true, as_of: '2020-01-01T00:00:00Z' } }), null);
  assert.equal(getAuthoritativeDataBalance({ profile: { balances: { data: '4.2 GB' } } }), null);
  assert.equal(getAuthoritativeDataBalance({ data: { data_balance: '4.2 GB' } }), null);
  assert.equal(getAuthoritativeDataBalance({ data: { data_balance: '4.2 GB', authoritative: true, as_of: asOf } }), '4.2 GB');
  assert.equal(typeof requestTmcelSelfServiceMenu, 'function');
  requestTmcelSelfServiceMenu((_key, fallback) => fallback);
  assert.equal(openedUssd, undefined, 'USSD is not opened before customer confirmation');
  alertButtons[0].onPress?.();
  assert.equal(openedUssd, undefined, 'Cancel leaves the phone handler closed');
  alertButtons[1].onPress();
  assert.equal(openedUssd, 'tel:*123%23');
});

test('hides the Home marketplace-picks section when CVM has no approved offers', () => {
  assert.equal(shouldShowMarketplacePicks([]), false);
  assert.equal(shouldShowMarketplacePicks(undefined), false);
  assert.equal(shouldShowMarketplacePicks([{ id: 'approved-offer' }]), true);
});

test('retains the CVM-approved USSD action from offer card through details normalization', () => {
  const source = {
    id: 81,
    title: 'Current data bundle',
    status: 'active',
    is_active: true,
    visible_to_mobile: true,
    eligibility: { is_eligible: true, status: 'eligible' },
    description: 'Current data bundle',
    benefit: '2GB data',
    validity: '1 day',
    price: 20,
    currency: 'MZN',
    customer_action_enabled: true,
    customer_action: {
      type: 'ussd',
      label: 'Continue',
      enabled: true,
      customer_safe: true,
      payload: { ussd_code: '*123#' },
    },
  };

  const [listed] = normalizeCustomerOffers([source]).map(normalizeCustomerOfferForDisplay);
  const details = normalizeOfferAsCampaignItem(listed);

  assert.equal(details.customer_action_enabled, true);
  assert.equal(details.action_type, 'ussd');
  assert.deepEqual(details.action_payload, { ussd_code: '*123#' });
});

test('requires explicit visibility and keeps unknown eligibility details-only', () => {
  const offers = normalizeCustomerOffers([
    { id: 'missing-visibility', status: 'active', is_active: true, eligibility: { is_eligible: true } },
    {
      id: 'missing-eligibility', status: 'active', is_active: true, visible_to_mobile: true,
      title: 'Current Data Bundle', description: 'Data for customers', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN',
      customer_action_enabled: true,
      customer_action: { type: 'ussd', enabled: true, customer_safe: true, payload: { ussd_code: '*123#' } },
    },
    {
      id: 'approved', status: 'active', is_active: true, visible_to_mobile: true,
      title: 'Current Data Bundle', description: 'Data for customers', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN',
      eligibility: { is_eligible: true },
    },
  ]);

  assert.deepEqual(offers.map((offer) => offer.id), ['missing-eligibility', 'approved']);
  const details = normalizeOfferAsCampaignItem(normalizeCustomerOfferForDisplay(offers[0]));
  assert.equal(details.customer_eligible, null);
  assert.equal(details.customer_action_enabled, false);
});

test('keeps deactivated money and loyalty rewards out of customer offers', () => {
  const offers = normalizeCustomerOffers([
    { id: 'bundle', title: 'Data bundle', description: 'High-speed internet bundle', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'active', category: 'data', visible_to_mobile: true, is_eligible: true },
    { id: 'momo', title: 'MoMo Cash Reward MZN 50', status: 'active', category: 'rewards' },
    { id: 'loyalty', title: 'Weekly Bonus', status: 'running', reward_type: 'YelloMola' },
  ]);

  assert.deepEqual(offers.map((offer) => offer.id), ['bundle']);
});

test('normalizes offer card copy and drops operator metadata before display', () => {
  const offer = normalizeCustomerOfferForDisplay({
    id: 5,
    name: 'Data Protection Audit',
    description: 'Subscriber is not part of the target segment.',
    category: 'scheduled',
    status: 'available',
    visible_to_mobile: true,
    segment_names: ['high value'],
    price: 20,
  });

  assert.equal(offer.title, '');
  assert.equal(offer.description, '');
  assert.equal(offer.category, 'Offer');
  assert.equal(offer.price, 20);
  assert.equal('segment_names' in offer, false);
});

test('preserves only customer-safe CVM promotion fields for offer cards', () => {
  const offer = normalizeCustomerOfferForDisplay({
    id: 12,
    title: 'Customer bundle',
    summary: 'An approved customer offer',
    benefit: 'Extra data',
    status: 'active',
    visible_to_mobile: true,
    eligibility: true,
    promo_badge: 'BONUS DATA',
    discount_pct: 15,
    internal_campaign_code: 'operator-only',
  });

  assert.equal(offer.promo_badge, 'BONUS DATA');
  assert.equal(offer.discount_pct, 15);
  assert.equal('internal_campaign_code' in offer, false);
});

test('unwraps the RTK Query data envelope so Marketplace can render the CVM feed', () => {
  const payload = unwrapMarketplacePayload({
    data: {
      offers: [{ id: 1, title: 'Live data offer' }],
      campaigns: [{ id: 2, title: 'Running campaign' }],
    },
  });

  assert.equal(payload.offers[0].title, 'Live data offer');
  assert.equal(payload.campaigns[0].title, 'Running campaign');
});

test('keeps API-normalized campaigns available to screens without filtering them twice', () => {
  const normalizedFeed = normalizeCampaignFeed({
    campaigns: [{
      id: 'active-campaign',
      title: 'Current campaign',
      summary: 'Customer-facing campaign',
      benefit: 'Bonus data',
      status: 'active',
      visible_to_mobile: true,
      is_eligible: true,
    }],
  });

  assert.deepEqual(getNormalizedCampaignItems(normalizedFeed).map(({ id }) => id), ['active-campaign']);
  assert.deepEqual(getNormalizedCampaignItems(normalizedFeed, true), []);

  const homeSource = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  const marketplaceSource = fs.readFileSync(path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'), 'utf8');
  assert.match(homeSource, /getNormalizedCampaignItems\(campaignResponse\)/);
  assert.match(homeSource, /campaignsAreStale[\s\S]*makeCustomerItemsReadOnly\(normalizedCampaigns\)/);
  assert.match(marketplaceSource, /getNormalizedCampaignItems\(campaignPayload\)/);
  assert.doesNotMatch(homeSource, /normalizeCampaignFeed\(campaignResponse/);
  assert.doesNotMatch(marketplaceSource, /normalizeCampaignFeed\(\{/);
});

test('preserves the CVM offer currency instead of assuming MZN', () => {
  const offer = normalizeCustomerOfferForDisplay({
    id: 3,
    title: 'Data bundle',
    status: 'available',
    currency: 'POINTS',
    price: 150,
  });

  assert.equal(offer.currency, 'POINTS');
});

test('usage insights stay unavailable unless CVM marks carrier history authoritative', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/usageSummary.ts'), 'utf8');
  const compiledUsage = typescript.transpileModule(source, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2020 },
  }).outputText;
  const usageModule = { exports: {} };
  new Function('require', 'exports', 'module', compiledUsage)(require, usageModule.exports, usageModule);

  const { normalizeUsagePayload, summarizeUsage } = usageModule.exports;
  assert.deepEqual(normalizeUsagePayload({ data: {
    usage_status: 'unavailable', usage_history: [], linked_lines: ['258833356033'],
  } }), {
    usage_status: 'unavailable', usage_history: [], linked_lines: ['258833356033'],
  });
  assert.deepEqual(summarizeUsage({ usage_history: [], linked_lines: ['258833356033'] }), {
    linkedLineCount: 1,
    averageDataGb: null,
    dailyUsage: [],
  });
  assert.deepEqual(summarizeUsage({
    usage_status: 'unavailable',
    usage_history: [{ data_mb: 1024 }],
    linked_lines: [],
  }), { linkedLineCount: null, averageDataGb: null, dailyUsage: [] });
  assert.deepEqual(summarizeUsage({
    usage_status: 'available',
    usage_history: [{ data_mb: 1024 }, { data_mb: 512 }],
    linked_lines: ['258833356033'],
  }), {
    linkedLineCount: 1,
    averageDataGb: '0.8',
    dailyUsage: [{ data_mb: 1024 }, { data_mb: 512 }],
  });
});

test('account does not present unavailable linked-line data as zero and uses non-interactive line rows', () => {
  const accountSource = fs.readFileSync(path.join(__dirname, '../src/screens/AccountScreen.tsx'), 'utf8');
  const linesSection = accountSource.slice(accountSource.indexOf("t('account.associatedLines"), accountSource.indexOf("t('account.accountSettings"));

  assert.match(accountSource, /usageSummary\.linkedLineCount === null/);
  assert.match(linesSection, /usageSummary\.linkedLineCount === null/);
  assert.doesNotMatch(linesSection, /<TouchableOpacity/);
});

test('airtime purchase controls expose field labels and selected state to assistive technology', () => {
  const purchaseSource = fs.readFileSync(path.join(__dirname, '../src/components/BuyAirtimeModal.tsx'), 'utf8');
  const selectorSource = fs.readFileSync(path.join(__dirname, '../src/components/PaymentProviderSelector.tsx'), 'utf8');

  assert.match(purchaseSource, /accessibilityRole="button"[\s\S]*accessibilityState=\{\{ selected: recipientOption === 'self' \}\}/);
  assert.match(purchaseSource, /accessibilityState=\{\{ selected: recipientOption === 'other' \}\}/);
  assert.match(purchaseSource, /accessibilityLabel=\{t\('wallet\.recipientNumber'/);
  assert.match(purchaseSource, /accessibilityLabel=\{t\('wallet\.customAmount'/);
  assert.match(selectorSource, /accessibilityRole="button"[\s\S]*accessibilityState=\{\{ selected: isSelected, disabled: prov\.disabled \}\}/);
});

test('mobile login diagnostics never log a full MSISDN and use the actual runtime platform', () => {
  const authSource = fs.readFileSync(path.join(__dirname, '../src/services/auth.context.tsx'), 'utf8');

  const loginDiagnostic = authSource.match(/console\.warn\('\[mobile\] login request start',\s*\{([^}]*)\}\);/);
  assert.ok(loginDiagnostic, 'login-start diagnostic remains available');
  assert.doesNotMatch(loginDiagnostic[1], /msisdn/i);
  assert.match(authSource, /platform:\s*Platform\.OS/);
});

test('campaign metadata contrast does not apply low-contrast opacity', () => {
  const homeSource = fs.readFileSync(path.join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');
  const accountSource = fs.readFileSync(path.join(__dirname, '../src/screens/AccountScreen.tsx'), 'utf8');

  assert.doesNotMatch(homeSource, /home\.campaignExpiry[\s\S]{0,220}opacity-60/);
  assert.match(accountSource, /color-white\/80 font-caption font-black text-center uppercase/);
});

test('wallet verification and account linking never report mocked success', async () => {
  const hookSource = fs.readFileSync(path.join(__dirname, '../src/hooks/useBiometricAuth.ts'), 'utf8');
  const compiledHook = typescript.transpileModule(hookSource, {
    compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2020 },
  }).outputText;
  const hookModule = { exports: {} };
  new Function('require', 'exports', 'module', compiledHook)(
    (name) => name === 'react'
      ? { useCallback: (fn) => fn, useState: (value) => [value, () => {}] }
      : { logger: { log() {} } },
    hookModule.exports,
    hookModule,
  );
  assert.equal(await hookModule.exports.useBiometricAuth().authenticate(), false);

  const walletAccess = fs.readFileSync(path.join(__dirname, '../src/services/walletAccess.ts'), 'utf8');
  assert.doesNotMatch(walletAccess, /mock-biometric-accepted/);
  assert.match(walletAccess, /ensureWalletAccess\s*=\s*async\s*\(biometricAssertion\?: string\)/);

  const linkingScreen = fs.readFileSync(path.join(__dirname, '../src/screens/MsisdnLinkingScreen.tsx'), 'utf8');
  assert.doesNotMatch(linkingScreen, /Mock: any 4 digits|Mock OTP sending/);
});

test('maps explicit nested CVM customer display terms without inventing missing values', () => {
  const [offer] = normalizeCustomerMarketplaceOffers({
    offers: [{
      id: 'cvm-offer-terms',
      item_kind: 'offer',
      status: 'active',
      is_active: true,
      visible_to_mobile: true,
      is_eligible: true,
      customer_display: {
        title: 'Malta M 10MT',
        summary: 'Bundle for Tmcel customers',
        benefit: '32 minutes and 40 SMS',
        price: 10,
        currency: 'MZN',
        validity: '1 day',
      },
    }],
  });

  assert.equal(offer.title, 'Malta M 10MT');
  assert.equal(offer.description, 'Bundle for Tmcel customers');
  assert.equal(offer.benefit, '32 minutes and 40 SMS');
  assert.equal(offer.price, 10);
  assert.equal(offer.currency, 'MZN');
  assert.equal(offer.validity, '1 day');

  const [incomplete] = normalizeCustomerMarketplaceOffers({
    offers: [{
      id: 'missing-cvm-terms',
      status: 'active',
      is_active: true,
      visible_to_mobile: true,
      customer_display: { title: 'Incomplete' },
    }],
  });
  assert.equal(incomplete, undefined);
});

test('normalizes the CVM mobile offer contract including ends_at and approved USSD instructions', () => {
  const [offer] = normalizeCustomerMarketplaceOffers({
    offers: [{
      id: 'cvm-mal-ta-20',
      offer_id: 105,
      item_kind: 'offer',
      title: 'Malta M 20MT',
      category: 'bundle',
      status: 'active',
      visible_to_mobile: true,
      eligibility: { status: 'eligible', is_eligible: true },
      starts_at: '2026-12-03T00:00:00Z',
      ends_at: '2027-01-01T00:00:00Z',
      customer_display: {
        title: 'Malta M 20MT',
        summary: 'Voice, SMS and data for three days.',
        benefit: '45 minutes, 200MB and 40 SMS',
        price: 20,
        currency: 'MZN',
        validity: '3 days',
      },
      customer_action: {
        enabled: true,
        customer_safe: true,
        type: 'ussd',
        label: 'Continue via Tmcel',
        payload: { ussd_code: '*123#', menu_instructions: 'Select option 6, Malta M.' },
      },
    }],
  });

  assert.equal(offer.id, '105');
  assert.equal(offer.description, 'Voice, SMS and data for three days.');
  assert.equal(offer.benefit, '45 minutes, 200MB and 40 SMS');
  assert.equal(offer.expiry, '2027-01-01T00:00:00Z');
  assert.equal(offer.customer_action_enabled, true);
  assert.equal(offer.action_payload.menu_instructions, 'Select option 6, Malta M.');
});

test('filters CVM offers whose ends_at has already passed', () => {
  const offers = normalizeCustomerOffers([{
    id: 'expired-cvm',
    title: 'Expired bundle',
    status: 'active',
    visible_to_mobile: true,
    eligibility: { is_eligible: true },
    description: 'An expired offer.',
    benefit: 'Data bundle',
    validity: '1 day',
    price: 10,
    currency: 'MZN',
    ends_at: '2020-01-01T00:00:00Z',
  }]);

  assert.deepEqual(offers, []);
});

test('formats offer points and only labels explicitly-MZN amounts as currency', () => {
  const formatterSource = fs.readFileSync(path.join(__dirname, '../src/services/formatters.ts'), 'utf8');
  const formatterCompiled = typescript.transpileModule(formatterSource, {
    compilerOptions: {
      module: typescript.ModuleKind.CommonJS,
      target: typescript.ScriptTarget.ES2020,
    },
  }).outputText;
  const formatterModule = { exports: {} };
  new Function('require', 'exports', 'module', formatterCompiled)(require, formatterModule.exports, formatterModule);
  const { formatOfferPrice } = formatterModule.exports;

  assert.match(formatOfferPrice(150, 'POINTS', 'en'), /150 points/);
  assert.match(formatOfferPrice(150, 'POINTS', 'pt'), /150 pontos/);
  assert.match(formatOfferPrice(20, 'MZN', 'en'), /MZN/);
  assert.doesNotMatch(formatOfferPrice(20, undefined, 'en'), /MZN/);
});

test('retains eligibility evidence instead of labeling every campaign available', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [
      { id: 'eligible', title: 'Current Offer', summary: 'Offer details', benefit: 'Bonus data', status: 'active', visible_to_mobile: true, is_eligible: true },
      { id: 'not-eligible', status: 'running', eligibility: 'Subscriber is not part of the target segment' },
      { id: 'unknown', title: 'Current Offer', summary: 'Offer details', validity: '1 day', status: 'live', visible_to_mobile: true },
    ],
  });

  assert.deepEqual(feed.campaigns.map((campaign) => campaign.customer_eligible), [true, null]);
});

test('does not fabricate campaign ids or enable USSD for unsupported source ids', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [
      {
        title: 'Missing id campaign', description: 'Data for eligible customers', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'active', visible_to_mobile: true,
        eligibility: { status: 'eligible', is_eligible: true },
        customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
      },
      {
        id: 'external-campaign-id', title: 'Unsupported action id', description: 'Data for eligible customers', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'active', visible_to_mobile: true,
        eligibility: { status: 'eligible', is_eligible: true },
        customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
      },
      {
        id: '1e2', title: 'Non-canonical action id', description: 'Data for eligible customers', benefit: '2GB data', validity: '1 day', price: 20, currency: 'MZN', status: 'active', visible_to_mobile: true,
        eligibility: { status: 'eligible', is_eligible: true },
        customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
      },
    ],
  });

  assert.deepEqual(feed.campaigns.map((campaign) => campaign.id), ['external-campaign-id', '1e2']);
  assert.ok(feed.campaigns.every((campaign) => campaign.customer_action_enabled === false));
  assert.ok(feed.campaigns.every((campaign) => !campaign.id.startsWith('campaign-')));
});

test('filters CVM campaigns explicitly marked ineligible in a nested eligibility object', () => {
  const feed = normalizeCampaignFeed({
    campaigns: [
      {
        id: 'ineligible',
        status: 'running',
        category: 'retention',
        eligibility: {
          status: 'ineligible',
          is_eligible: false,
          message: 'Subscriber is not part of the target segment',
        },
      },
      { id: 'eligible', title: 'Current Offer', summary: 'Offer details', benefit: 'Bonus data', status: 'running', visible_to_mobile: true, eligibility: { status: 'eligible', is_eligible: true, message: 'Eligible' } },
    ],
  });

  assert.deepEqual(feed.campaigns.map((campaign) => campaign.id), ['eligible']);
  assert.equal(feed.campaigns[0].customer_eligible, true);
});

test('fails closed on the current UAT feed records until CVM supplies active state', () => {
  const campaigns = normalizeCampaignFeed({
    campaigns: [
      { id: 'netgiro', title: 'NetGiro 100MT Unlimited Upsell', category: 'scheduled', eligibility: { status: 'unavailable' } },
      { id: 'audit', title: 'Data Protection Audit', category: 'retention', eligibility: { status: 'ineligible', is_eligible: false } },
    ],
  });
  const offers = normalizeCustomerOffers([
    { id: 'data', title: 'TMcel Super Data 10GB', category: 'lifestyle' },
    { id: 'momo', title: 'MoMo Cash Reward MZN 50', category: 'lifestyle' },
  ]);

  assert.deepEqual(campaigns.campaigns, []);
  assert.deepEqual(offers, []);
});

test('exposes a USSD CTA only when CVM explicitly marks it safe and eligible', () => {
  const safe = normalizeCampaignItem({
    id: 81,
    status: 'active',
    visible_to_mobile: true,
    eligibility: { status: 'eligible', is_eligible: true },
    customer_action_enabled: true,
    customer_action: {
      enabled: true,
      customer_safe: true,
      type: 'ussd',
      label: 'Continue via Tmcel',
      payload: { ussd_code: '*123#' },
    },
  });
  const inferred = normalizeCampaignItem({
    id: 82,
    status: 'active',
    primary_channel: 'ussd',
    action_type: 'ussd',
    action_payload: { ussd_code: '*456#' },
  });

  assert.equal(safe.customer_action_enabled, true);
  assert.equal(safe.action_type, 'ussd');
  assert.equal(inferred.customer_action_enabled, false);
});

test('preserves customer display terms and menu guidance only for an approved USSD action', () => {
  const item = normalizeCampaignItem({
    id: 'malta-10',
    campaign_id: 106,
    title: 'Malta M 10MT',
    status: 'active',
    visible_to_mobile: true,
    is_eligible: true,
    customer_display: { price: 10, currency: 'MZN', validity: '1 day', benefit: '32 minutes and 40 SMS' },
    customer_action: {
      enabled: true,
      customer_safe: true,
      type: 'ussd',
      label: 'Continue on phone menu',
      payload: { ussd_code: '*123#', menu_instruction: 'Select option 6, Malta M', operator_note: 'internal note' },
    },
  });

  assert.equal(item.price, 10);
  assert.equal(item.currency, 'MZN');
  assert.equal(item.validity, '1 day');
  assert.equal(item.menu_instructions, 'Select option 6, Malta M');
  assert.equal(JSON.stringify(item).includes('internal note'), false);

  const unapproved = normalizeCampaignItem({
    ...{
      id: 'malta-hidden', status: 'active', visible_to_mobile: true, is_eligible: true,
      customer_display: { price: 10, currency: 'MZN', validity: '1 day' },
      customer_action: { enabled: false, customer_safe: false, type: 'ussd', payload: { ussd_code: '*123#', menu_instruction: 'Select option 6' } },
    },
  });
  assert.equal(unapproved.menu_instructions, '');
});

test('does not surface legacy purchase metadata as an in-app payment CTA', () => {
  const item = normalizeCampaignItem({
    id: 83,
    status: 'active',
    customer_action_enabled: true,
    customer_action: {
      enabled: true,
      type: 'purchase',
      payload: { packageRef: 'DATA-1', amount: 20, allowedPaymentProviders: ['emola'] },
    },
  });

  assert.equal(item.customer_action_enabled, false);
  assert.equal(item.action_type, 'none');
  assert.equal(item.cta_label, 'View Details');
  assert.deepEqual(item.action_payload, {});
});

test('removes internal CVM copy, lifecycle labels, and segment-targeting details', () => {
  const campaign = normalizeCampaignItem({
    id: 84,
    title: 'NetGiro 100MT Unlimited Upsell',
    type: 'scheduled',
    status: 'active',
    category: 'scheduled',
    description: 'Marketable Tmcel prepaid base; no network, package, or recharge filter.',
    eligibility: {
      status: 'eligible',
      is_eligible: true,
      message: 'Customer matches the campaign audience criteria',
    },
  });

  assert.equal(campaign.category, 'Campaign');
  assert.equal(campaign.title, '');
  assert.equal(campaign.summary, '');
  assert.equal(campaign.eligibility, 'Available to you.');
  assert.doesNotMatch(`${campaign.title} ${campaign.category} ${campaign.summary} ${campaign.eligibility}`, /scheduled|marketable|network|filter|audience criteria|upsell/i);
});

test('records confirmed attempt before opening USSD and then marks handoff requested', async () => {
  const item = normalizeCampaignItem({
    id: 81,
    status: 'active',
    visible_to_mobile: true,
    eligibility: { status: 'eligible', is_eligible: true },
    customer_action_enabled: true,
    customer_action: {
      enabled: true,
      customer_safe: true,
      type: 'ussd',
      payload: { ussd_code: '*123#' },
    },
  });
  const calls = [];
  const result = await performCampaignUssdHandoff(item, {
    createAttempt: async (body) => {
      calls.push(['record', body]);
      return { data: { attempt_id: 'attempt-1' } };
    },
    openDialer: async (ussdCode) => calls.push(['open-dialer', ussdCode]),
    updateAttempt: async (_attemptId, body) => calls.push(['status', body]),
    idempotencyKey: 'test-action-key',
  });

  assert.deepEqual(calls.map(([name]) => name), ['record', 'open-dialer', 'status']);
  assert.equal(calls[0][1].campaign_id, 81);
  assert.equal(calls[1][1], '*123#');
  assert.equal(calls[2][1].status, 'handoff_requested');
  assert.equal(result.outcome, 'unknown');
});

test('USSD confirmation shows the exact CVM-approved dial string before handoff', () => {
  const hookSource = fs.readFileSync(path.join(__dirname, '../src/hooks/useCampaignUssdAction.ts'), 'utf8');
  const confirmation = hookSource.slice(hookSource.indexOf('const confirmationBody'), hookSource.indexOf("t('campaign.confirmUssdTitle'"));
  assert.match(confirmation, /item\.action_payload\.ussd_code/);
});

test('USSD handoff is wired to the explicit dialer adapter', () => {
  const hookSource = fs.readFileSync(path.join(__dirname, '../src/hooks/useCampaignUssdAction.ts'), 'utf8');
  assert.match(hookSource, /openDialer:\s*openUssdDialer/);
});

test('Android USSD launch uses ACTION_DIAL without phone-call permission', () => {
  const dialerSource = fs.readFileSync(path.join(__dirname, '../src/services/ussdDialer.ts'), 'utf8');
  // Expo generates the native manifest during prebuild, so clean CI validates its source config.
  const appConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8'));
  assert.match(dialerSource, /android\.intent\.action\.DIAL/);
  assert.doesNotMatch(dialerSource, /android\.intent\.action\.CALL/);
  assert.ok(appConfig.expo.android.blockedPermissions.includes('android.permission.CALL_PHONE'));
});

test('legacy generic campaign launcher cannot bypass confirmed USSD handoff', async () => {
  await assert.rejects(
    launchCampaignAction({ action_type: 'ussd', action_payload: { ussd_code: '*123#' } }),
    /confirmed CVM handoff/,
  );
});

test('does not open USSD when the attempt record fails and records handoff failure', async () => {
  const item = normalizeCampaignItem({
    id: 81,
    status: 'active',
    visible_to_mobile: true,
    eligibility: { status: 'eligible', is_eligible: true },
    customer_action_enabled: true,
    customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
  });
  const opened = [];

  await assert.rejects(
    performCampaignUssdHandoff(item, {
      createAttempt: async () => { throw new Error('CVM unavailable'); },
      openDialer: async (ussdCode) => opened.push(ussdCode),
      updateAttempt: async () => {},
      idempotencyKey: 'test-action-key',
    }),
    /CVM unavailable/,
  );
  assert.deepEqual(opened, []);
});

test('records failed dialer handoff without claiming purchase success', async () => {
  const item = normalizeCampaignItem({
    id: 81,
    status: 'active',
    visible_to_mobile: true,
    eligibility: { status: 'eligible', is_eligible: true },
    customer_action_enabled: true,
    customer_action: { enabled: true, customer_safe: true, type: 'ussd', payload: { ussd_code: '*123#' } },
  });
  const statuses = [];

  await assert.rejects(
    performCampaignUssdHandoff(item, {
      createAttempt: async () => ({ data: { attempt_id: 'attempt-2' } }),
      openDialer: async () => { throw new Error('No phone app'); },
      updateAttempt: async (_attemptId, body) => statuses.push(body.status),
      idempotencyKey: 'test-action-key-2',
    }),
    /No phone app/,
  );
  assert.deepEqual(statuses, ['handoff_failed']);
});
