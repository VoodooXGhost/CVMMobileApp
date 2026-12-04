const unwrap = (payload: any) => payload?.data ?? payload ?? {};

const parseBalance = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(value.trim())) return null;
  const parsed = Number(value.trim().replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/** Reads only explicit values from the dedicated balance response; never consults profile data. */
export const getAuthoritativeAirtimeBalance = (payload: unknown): number | null => {
  const source = unwrap(payload);
  return parseBalance(source?.airtimeBalance ?? source?.airtime_balance ?? source?.balances?.airtime);
};

/** Data is shown only when the balance endpoint explicitly returns it. */
export const getAuthoritativeDataBalance = (payload: unknown): string | null => {
  const source = unwrap(payload);
  const value = source?.dataBalance ?? source?.data_balance ?? source?.balances?.data;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};
