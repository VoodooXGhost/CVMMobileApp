import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

const USSD_PATTERN = /^\*[0-9*#]{1,79}#$/;

/** Opens the handset dialer with a CVM-approved code; it never places a call itself. */
export const openUssdDialer = async (ussdCode: string): Promise<void> => {
  const code = String(ussdCode ?? '').trim();
  if (!USSD_PATTERN.test(code)) {
    throw new Error('The approved Tmcel USSD code is invalid.');
  }

  if (Platform.OS === 'android') {
    await IntentLauncher.startActivityAsync('android.intent.action.DIAL', {
      data: `tel:${code.replace(/#/g, '%23')}`,
    });
    return;
  }

  await Linking.openURL(`tel:${code.replace(/#/g, '%23')}`);
};
