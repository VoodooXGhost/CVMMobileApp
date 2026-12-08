import { Alert, Linking } from 'react-native';

const unwrap = (payload: any) => payload?.data ?? payload ?? {};
const BALANCE_MAX_AGE_MS = 5 * 60 * 1000;

const isFreshAuthoritativeCarrierSnapshot = (payload: unknown) => {
  const source = unwrap(payload);
  const observedAt = source?.as_of ?? source?.asOf ?? source?.observed_at;
  const observedAtMs = typeof observedAt === 'string' || typeof observedAt === 'number'
    ? new Date(observedAt).getTime()
    : Number.NaN;
  const ageMs = Date.now() - observedAtMs;
  return (source?.authoritative === true || source?.is_authoritative === true) &&
    Number.isFinite(observedAtMs) && ageMs >= -60_000 && ageMs <= BALANCE_MAX_AGE_MS;
};

const parseBalance = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(value.trim())) return null;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/** Reads only explicit values from the dedicated balance response; never consults profile data. */
export const getAuthoritativeAirtimeBalance = (payload: unknown): number | null => {
  const source = unwrap(payload);
  if (!isFreshAuthoritativeCarrierSnapshot(payload)) return null;
  return parseBalance(source?.airtimeBalance ?? source?.airtime_balance ?? source?.balances?.airtime);
};

/** Data is shown only when the carrier snapshot is explicitly authoritative and fresh. */
export const getAuthoritativeDataBalance = (payload: unknown): string | null => {
  const source = unwrap(payload);
  if (!isFreshAuthoritativeCarrierSnapshot(payload)) return null;
  const value = source?.dataBalance ?? source?.data_balance ?? source?.balances?.data;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

/** Open Tmcel's self-service menu only after the customer confirms the handoff. */
export const requestTmcelSelfServiceMenu = (translate: (key: string, fallback?: string) => string) => {
  Alert.alert(
    translate('home.ussdBalanceTitle', 'Check through Tmcel USSD'),
    translate('home.ussdBalancePrompt', "This opens Tmcel's self-service menu. Any package activation will require a separate selection and confirmation."),
    [
      { text: translate('common.cancel', 'Cancel'), style: 'cancel' as const },
      {
        text: translate('common.continue', 'Continue'),
        onPress: () => {
          void Linking.openURL('tel:*123%23').catch(() => {
            Alert.alert(
              translate('home.ussdOpenErrorTitle', 'USSD unavailable'),
              translate('home.ussdOpenError', 'This device could not open the Tmcel self-service menu.'),
            );
          });
        },
      },
    ],
  );
};
