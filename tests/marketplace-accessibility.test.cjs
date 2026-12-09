const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const formatterSource = fs.readFileSync(
  path.join(__dirname, '../src/services/formatters.ts'),
  'utf8',
);
const compiled = typescript.transpileModule(formatterSource, {
  compilerOptions: {
    module: typescript.ModuleKind.CommonJS,
    target: typescript.ScriptTarget.ES2020,
  },
}).outputText;
const formatterModule = { exports: {} };
new Function('require', 'exports', 'module', compiled)(require, formatterModule.exports, formatterModule);

test('offer accessibility summary includes visible promotion and discount terms', () => {
  const label = formatterModule.exports.buildMarketplaceOfferAccessibilityLabel({
    actionLabel: 'View details',
    title: 'Offer title from CVM',
    price: 50,
    currency: 'MZN',
    promoBadge: 'Limited time',
    discountPercent: 20,
    discountSuffix: 'OFF',
  });

  assert.match(label, /Limited time/);
  assert.match(label, /20% OFF/);
});

test('campaign bookmark label identifies the campaign being saved', () => {
  const campaignCard = fs.readFileSync(
    path.join(__dirname, '../src/components/CampaignCard.tsx'),
    'utf8',
  );

  assert.match(campaignCard, /accessibilityLabel=\{`\$\{campaign\.saved \? t\('home\.removeSavedCampaign'[\s\S]*campaign\.title/);
});

test('display-only CVM offers are labeled on Marketplace and Home offer cards', () => {
  const marketplace = fs.readFileSync(
    path.join(__dirname, '../src/screens/MarketplaceScreen.tsx'),
    'utf8',
  );
  const home = fs.readFileSync(
    path.join(__dirname, '../src/screens/HomeScreen.tsx'),
    'utf8',
  );

  assert.match(marketplace, /product\.display_only \?\s*\([\s\S]*?marketplace\.informationOnly/);
  assert.equal((home.match(/accessibilityLabel=\{`\$\{offer\.display_only \?/g) ?? []).length, 2);
  assert.match(home, /offer\.display_only \?\s*\([\s\S]*?marketplace\.informationOnly/);
  assert.match(marketplace, /actionLabel: product\.display_only[\s\S]*marketplace\.informationOnly/);
});
