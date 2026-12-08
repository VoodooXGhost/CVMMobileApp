const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8')).expo;
const versionCodeHelper = path.join(__dirname, '../scripts/get-play-version-code.js');

test('Android release excludes unused elevated and external-storage permissions', () => {
  assert.equal(config.version, '1.0.2');
  assert.equal(config.android.versionCode, 10);
  const blocked = new Set(config.android.blockedPermissions);
  for (const permission of [
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.RECORD_AUDIO',
    'android.permission.SYSTEM_ALERT_WINDOW',
  ]) {
    assert.ok(blocked.has(permission), `${permission} must not ship in the Play bundle`);
  }

  const cameraPlugin = config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-camera');
  assert.equal(cameraPlugin?.[1]?.recordAudioAndroid, false);
});

test('Play release defaults its version code from the app configuration', () => {
  const versionCode = execFileSync(process.execPath, [versionCodeHelper], {
    env: { ...process.env, TMCEL_PLAY_VERSION_CODE: '' },
  }).toString().trim();
  assert.equal(Number(versionCode), config.android.versionCode);
});
