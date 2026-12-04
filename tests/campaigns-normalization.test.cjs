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
  normalizeCampaignItem,
  normalizeOfferAsCampaignItem,
  normalizeCustomerOffers,
  normalizeCustomerOfferForDisplay,
  shouldShowMarketplacePicks,
  getCampaignFeedState,
  CUSTOMER_CAMPAIGNS_FEED_PATHS,
  CUSTOMER_OFFERS_FEED_PATHS,
  normalizeCustomerMarketplaceOffers,
  unwrapMarketplacePayload,
  performCampaignUssdHandoff,
} = campaignModule.exports;

test('campaign feed state prioritizes a connection error over stale cached items', () => {
  assert.equal(getCampaignFeedState({ isFetching: false, isError: true, itemCount: 2 }), 'error');
  assert.equal(getCampaignFeedState({ isFetching: true, isError: false, itemCount: 0 }), 'loading');
  assert.equal(getCampaignFeedState({ isFetching: false, isError: false, itemCount: 0 }), 'empty');
  assert.equal(getCampaignFeedState({ isFetching: false, isError: false, itemCount: 2 }), 'ready');
});

test('customer campaign and offer feeds use only the canonical CVM mobile endpoints', () => {
  assert.deepEqual(CUSTOMER_CAMPAIGNS_FEED_PATHS, ['/api/v1/mobile/v1/campaigns']);
  assert.deepEqual(CUSTOMER_OFFERS_FEED_PATHS, ['/api/v1/mobile/v1/offers']);
});

test('marketplace offer normalization reads only the shared CVM offers feed', () => {
  const payload = {
    data: {
      offers: [
        { id: 15, title: 'CVM Data Bundle', status: 'active', is_active: true, visible_to_mobile: true, customer_eligible: true, currency: 'MZN', price: 20 },
        { id: 16, title: 'Expired Bundle', status: 'expired', is_active: false, visible_to_mobile: true, customer_eligible: true, price: 10 },
      ],
    },
  };
  const fromHome = normalizeCustomerMarketplaceOffers(payload);
  const fromMarketplace = normalizeCustomerMarketplaceOffers(payload);

  assert.deepEqual(fromHome, fromMarketplace);
  assert.deepEqual(fromHome.map(({ id, title }) => ({ id, title })), [{ id: '15', title: 'CVM Data Bundle' }]);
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
      { id: 'active-1', title: 'Current promo', status: 'active', type: 'active', visible_to_mobile: true, is_eligible: true },
      { id: 'running-1', title: 'Running promo', status: 'running', type: 'retention', visible_to_mobile: true, is_eligible: true },
    ],
  });

  assert.equal(feed.campaigns.length, 2);
  assert.equal(feed.campaigns[0].category, 'Campaign');
  assert.equal(feed.campaigns[1].category, 'retention');
});

test('filters non-live and expired offers before normalizing customer cards', () => {
  const offers = normalizeCustomerOffers([
    { id: 'live', title: 'Live data offer', status: 'running', category: 'data', visible_to_mobile: true, is_eligible: true },
    { id: 'scheduled', title: 'Upcoming offer', status: 'scheduled' },
    { id: 'hidden', title: 'Internal offer', visible_to_mobile: false },
    { id: 'expired', title: 'Expired offer', expires_at: '2020-01-01T00:00:00Z' },
  ]);

  assert.deepEqual(offers.map((offer) => offer.id), ['live']);
  assert.equal(offers[0].title, 'Live data offer');
});

test('hides the Home marketplace-picks section when CVM has no approved offers', () => {
  assert.equal(shouldShowMarketplacePicks([]), false);
  assert.equal(shouldShowMarketplacePicks(undefined), false);
  assert.equal(shouldShowMarketplacePicks([{ id: 'approved-offer' }]), true);
});

test('retains the CVM-approved USSD action from offer card through details normalization', () => {
  const source = {
    id: 'offer-ussd-1',
    title: 'Current data bundle',
    status: 'active',
    is_active: true,
    visible_to_mobile: true,
    eligibility: { is_eligible: true, status: 'eligible' },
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
      customer_action_enabled: true,
      customer_action: { type: 'ussd', enabled: true, customer_safe: true, payload: { ussd_code: '*123#' } },
    },
    {
      id: 'approved', status: 'active', is_active: true, visible_to_mobile: true,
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
    { id: 'bundle', title: 'Data bundle', status: 'active', category: 'data', visible_to_mobile: true, is_eligible: true },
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

  assert.equal(offer.title, 'Tmcel Offer');
  assert.equal(offer.description, '');
  assert.equal(offer.category, 'Offer');
  assert.equal(offer.price, 20);
  assert.equal('segment_names' in offer, false);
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
      { id: 'eligible', status: 'active', visible_to_mobile: true, is_eligible: true },
      { id: 'not-eligible', status: 'running', eligibility: 'Subscriber is not part of the target segment' },
      { id: 'unknown', status: 'live', visible_to_mobile: true },
    ],
  });

  assert.deepEqual(feed.campaigns.map((campaign) => campaign.customer_eligible), [true, null]);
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
      { id: 'eligible', status: 'running', visible_to_mobile: true, eligibility: { status: 'eligible', is_eligible: true, message: 'Eligible' } },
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
  assert.equal(campaign.title, 'Tmcel Campaign');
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
    openURL: async (uri) => calls.push(['open', uri]),
    updateAttempt: async (_attemptId, body) => calls.push(['status', body]),
    idempotencyKey: 'test-action-key',
  });

  assert.deepEqual(calls.map(([name]) => name), ['record', 'open', 'status']);
  assert.equal(calls[0][1].campaign_id, 81);
  assert.equal(calls[1][1], 'tel:*123%23');
  assert.equal(calls[2][1].status, 'handoff_requested');
  assert.equal(result.outcome, 'unknown');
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
      openURL: async (uri) => opened.push(uri),
      updateAttempt: async () => {},
      idempotencyKey: 'test-action-key',
    }),
    /CVM unavailable/,
  );
  assert.deepEqual(opened, []);
});

test('records failed OS handoff without claiming purchase success', async () => {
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
      openURL: async () => { throw new Error('No phone app'); },
      updateAttempt: async (_attemptId, body) => statuses.push(body.status),
      idempotencyKey: 'test-action-key-2',
    }),
    /No phone app/,
  );
  assert.deepEqual(statuses, ['handoff_failed']);
});
