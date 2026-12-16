import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';

const USSD_PATTERN = /^\*[0-9*#]{1,79}#$/;

export class UssdDialerUnavailableError extends Error {
  readonly code = 'ussd_dialer_unavailable';
  readonly ussdCode: string;

  constructor(ussdCode: string) {
    super('This device has no phone handler for the approved Tmcel USSD menu.');
    this.name = 'UssdDialerUnavailableError';
    this.ussdCode = ussdCode;
  }
}

/** Opens the handset dialer with a CVM-approved code; it never places a call itself. */
export const openUssdDialer = async (ussdCode: string): Promise<void> => {
  const code = String(ussdCode ?? '').trim();
  if (!USSD_PATTERN.test(code)) {
    throw new Error('The approved Tmcel USSD code is invalid.');
  }

  const dialUri = `tel:${code.replace(/#/g, '%23')}`;

  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.DIAL', { data: dialUri });
      return;
    } catch {
      // Some Android environments, including BlueStacks, do not register a DIAL activity.
      // Try React Native's URI resolver before reporting that the device cannot dial.
      try {
        await Linking.openURL(dialUri);
        return;
      } catch {
        throw new UssdDialerUnavailableError(code);
      }
    }
  }

  try {
    await Linking.openURL(dialUri);
  } catch {
    throw new UssdDialerUnavailableError(code);
  }
};
