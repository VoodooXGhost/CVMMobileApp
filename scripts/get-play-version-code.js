const appConfig = require('../app.json').expo;

// Keep Play's default version code tied to the checked-in Expo configuration.
process.stdout.write(`${appConfig.android.versionCode}\n`);
