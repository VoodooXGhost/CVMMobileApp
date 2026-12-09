const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const componentPath = path.join(__dirname, '../src/components/ReceiveMoneySheet.tsx');
const component = fs.readFileSync(componentPath, 'utf8');

test('receive-money sheet only presents the real number and share action', () => {
  assert.doesNotMatch(component, /<Svg\b|<Path\b|<Rect\b/);
  assert.doesNotMatch(component, /Show this QR code/);
  assert.match(component, /Share your Tmcel number/);
  assert.match(component, /\{msisdn \|\| t\('wallet\.numberUnavailable'/);
  assert.match(component, /Share\.share\(/);
});

test('Rewards does not advertise a hardcoded referral code or unserved quest rewards', () => {
  const rewardsPath = path.join(__dirname, '../src/screens/RewardsScreen.tsx');
  const rewards = fs.readFileSync(rewardsPath, 'utf8');

  assert.doesNotMatch(rewards, /TMCEL-PULSE-7851|500 YelloMola|rewardText="500 YM"/);
  assert.doesNotMatch(rewards, /multiplier: 1\.2x|Spend 50 YM|guaranteed prize/i);
  assert.doesNotMatch(rewards, /\?\? 'daily_streak'|Mystery Box prize|current_streak \|\| 0/);
  assert.doesNotMatch(rewards, /<QuestRow\b/);
});

test('Rewards never treats ordinary offers as a YM redemption catalogue', () => {
  const rewardsPath = path.join(__dirname, '../src/screens/RewardsScreen.tsx');
  const rewards = fs.readFileSync(rewardsPath, 'utf8');

  assert.doesNotMatch(rewards, /useGetOffersDataQuery|useRedeemOfferMutation|handleRedeem|RewardCatalogCard/);
  assert.match(rewards, /rewards\.catalogUnavailable/);
});

test('Rewards never invents loyalty defaults or blocks content on the optional games feed', () => {
  const rewards = fs.readFileSync(path.join(__dirname, '../src/screens/RewardsScreen.tsx'), 'utf8');
  const loyalty = fs.readFileSync(path.join(__dirname, '../src/components/LoyaltyTierCard.tsx'), 'utf8');

  assert.doesNotMatch(loyalty, /current_tier \|\| 'Bronze'|points_balance \|\| 0/);
  assert.match(loyalty, /loyalty\.at_max_tier === true/);
  assert.match(loyalty, /rewards\.loyaltyUnavailable/);
  assert.match(rewards, /if \(isHomeLoading\)/);
  assert.doesNotMatch(rewards, /if \(isHomeLoading \|\| isGamesLoading\)/);
  assert.match(rewards, /gamesLoading/);
});

test('Airtime purchase presets do not fall back to legacy shop data', () => {
  const apiSlice = fs.readFileSync(path.join(__dirname, '../src/services/apiSlice.ts'), 'utf8');
  const bundlesQuery = apiSlice.slice(apiSlice.indexOf('getBundlesData:'), apiSlice.indexOf('getGamesData:'));

  assert.match(bundlesQuery, /\/api\/v1\/mobile\/v1\/bundles/);
  assert.doesNotMatch(bundlesQuery, /\/api\/shop|CUSTOMER_OFFERS_FEED_PATHS/);
});

test('The CI typecheck script runs TypeScript, not only Expo configuration', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  assert.match(manifest.scripts.typecheck, /tsc --noEmit/);
});

test('spin wheel never invents prize slices or substitutes a missing CVM prize', () => {
  const spinPath = path.join(__dirname, '../src/components/SpinWheelModal.tsx');
  const spin = fs.readFileSync(spinPath, 'utf8');

  assert.doesNotMatch(spin, /50 YM|500 YM|Free SMS|100 MB|Try Again|1 GB|Bonus Reward/);
  assert.match(spin, /const WHEEL_COLORS/);
  assert.match(spin, /result\?\.prize\?\.label \?\?/);
  assert.match(spin, /typeof result\?\.prize\?\.currency === 'string'/);
});
