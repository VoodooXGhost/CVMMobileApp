const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8')).expo;
const releaseScript = fs.readFileSync(path.join(__dirname, '../../scripts/build_android_aab_release.sh'), 'utf8');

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
  assert.match(releaseScript, /APP_VERSION_CODE=.*expo\.android\.versionCode/);
  assert.match(releaseScript, /TMCEL_PLAY_VERSION_CODE:-\$APP_VERSION_CODE/);
  assert.doesNotMatch(releaseScript, /TMCEL_PLAY_VERSION_CODE:-2/);
});
