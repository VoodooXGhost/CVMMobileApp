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

/**
 * Opens the handset dialer with a CVM-approved code; it never places a call itself.
 * Samsung and carrier dialers differ in whether they accept an encoded or raw
 * hash in a tel URI, so try both forms through safe, user-confirmed intents.
 */
export const openUssdDialer = async (ussdCode: string): Promise<void> => {
  const code = String(ussdCode ?? '').trim();
  if (!USSD_PATTERN.test(code)) {
    throw new Error('The approved Tmcel USSD code is invalid.');
  }

  const encodedDialUri = `tel:${code.replace(/#/g, '%23')}`;
  const fullyEncodedDialUri = `tel:${code.replace(/\*/g, '%2A').replace(/#/g, '%23')}`;
  const rawDialUri = `tel:${code}`;

  if (Platform.OS === 'android') {
    const FLAG_ACTIVITY_NEW_TASK = 268435456;
    const attempts: Array<() => Promise<unknown>> = [
      () => IntentLauncher.startActivityAsync('android.intent.action.DIAL', { data: encodedDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      // Some Samsung dialers require both the star and hash to be URI-encoded.
      () => IntentLauncher.startActivityAsync('android.intent.action.DIAL', { data: fullyEncodedDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      () => IntentLauncher.startActivityAsync('android.intent.action.DIAL', { data: rawDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      // A few Samsung builds expose the phone handler through VIEW but not DIAL.
      () => IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: encodedDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      () => IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: fullyEncodedDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      () => IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: rawDialUri, flags: FLAG_ACTIVITY_NEW_TASK }),
      () => Linking.openURL(encodedDialUri),
      () => Linking.openURL(fullyEncodedDialUri),
      () => Linking.openURL(rawDialUri),
    ];

    for (const attempt of attempts) {
      try {
        await attempt();
        return;
      } catch {
        // Continue through compatible non-calling handlers before reporting failure.
      }
    }

    throw new UssdDialerUnavailableError(code);
  }

  try {
    await Linking.openURL(encodedDialUri);
  } catch {
    throw new UssdDialerUnavailableError(code);
  }
};
