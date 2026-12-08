const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../app.json'), 'utf8')).expo;

test('Android release excludes unused elevated and external-storage permissions', () => {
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
