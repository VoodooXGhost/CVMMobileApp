const feedNames = new Set([
  'getHomeData', 'getUsageData', 'getOffersData', 'getCvmMarketplace',
  'getCampaignsData', 'getStorePackageCatalog', 'getAirtimeBalance',
]);

const failureKinds = new Set(['FETCH_ERROR', 'PARSING_ERROR', 'TIMEOUT_ERROR', 'CUSTOM_ERROR']);
const isHttpStatus = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;

export const describeFeedFailure = (
  profile: string,
  endpoint: string,
  failure: { status?: unknown; originalStatus?: unknown },
) => {
  if (profile !== 'validation' || !feedNames.has(endpoint)) return null;
  // Never copy response bodies, errors, headers, URLs, or subscriber data into logs.
  const { status, originalStatus } = failure;
  return {
    endpoint,
    status: isHttpStatus(status) || (typeof status === 'string' && failureKinds.has(status))
      ? status : 'UNKNOWN',
    ...(isHttpStatus(originalStatus) ? { httpStatus: originalStatus } : {}),
  };
};
