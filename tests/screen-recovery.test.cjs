const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const read = (relativePath) => fs.readFileSync(path.join(__dirname, relativePath), 'utf8');

test('Home notification inbox is fetched only through its on-demand user action', () => {
  const source = read('../src/screens/HomeScreen.tsx');
  const apiSource = read('../src/services/apiSlice.ts');
  assert.match(source, /useLazyGetNotificationsQuery/);
  assert.doesNotMatch(source, /useGetNotificationsQuery/);
  assert.match(apiSource, /useLazyGetNotificationsQuery,/);
  assert.match(source, /const handleOpenNotifications = async \(\) =>/);
  assert.match(source, /getNotifications\(\{ limit: 20, cursor: null, unread_only: false \}\)\.unwrap\(\)/);
});

test('Home dashboard error state exposes an accessible retry wired to the query', () => {
  const source = read('../src/screens/HomeScreen.tsx');
  const errorBlock = source.slice(source.indexOf('if (error) {'), source.indexOf('\n  return (\n    <SafeAreaView'));
  assert.match(errorBlock, /accessibilityRole="button"/);
  assert.match(errorBlock, /accessibilityLabel=\{t\('home\.retryDashboard'/);
  assert.match(errorBlock, /onPress=\{\(\) => void refetch\(\)\}/);
});

test('Services error state exposes an accessible retry wired to all service queries', () => {
  const source = read('../src/screens/WalletScreen.tsx');
  const errorBlock = source.slice(source.indexOf('if (homeError) {'), source.indexOf('\n  const homeData'));
  assert.match(errorBlock, /accessibilityRole="button"/);
  assert.match(errorBlock, /accessibilityLabel=\{t\('wallet\.retryServices'/);
  assert.match(errorBlock, /onPress=\{\(\) => void handleRefresh\(\)\}/);
});

test('Recent Activity header does not display a dead navigation chevron', () => {
  const source = read('../src/screens/WalletScreen.tsx');
  const section = source.slice(source.indexOf('{/* Transaction History */'), source.indexOf('<View className="space-y-sm">'));
  assert.doesNotMatch(section, /ChevronRight/);
  assert.doesNotMatch(section, /<TouchableOpacity/);
});

test('Portuguese campaign labels use correct Mozambique Portuguese accents', () => {
  const source = read('../src/services/i18n.tsx');
  const portuguese = source.slice(source.indexOf('pt: {'));
  for (const label of ['Promoção', 'Retenção', 'Benefício', 'Preço', 'Instruções do menu USSD', 'Esta ação abrirá o menu USSD', 'não confirma uma compra ou ativação']) {
    assert.ok(portuguese.includes(label), `Expected Portuguese translation: ${label}`);
  }
});
