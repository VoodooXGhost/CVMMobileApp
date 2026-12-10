import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import { platformStorage } from './storage';
import { logger } from './logger';
import { getZeroRateRequestHeaders, runtimeConfig } from '../config/runtime';
import { invalidateAuthSession, refreshAuthSession } from './session';
import { normalizeLoyaltyPayload } from './loyalty';
import { normalizeGamesPayload, normalizeGamificationPayload } from './games';
import { normalizeUsagePayload } from './usageSummary';
import { describeFeedFailure } from './feedDiagnostics';
import {
  CUSTOMER_CAMPAIGNS_FEED_PATHS,
  CUSTOMER_OFFERS_FEED_PATHS,
  STORE_PACKAGE_CATALOG_PATHS,
  normalizeCampaignFeed,
  normalizeCustomerBundleCatalog,
  normalizeInformationOnlyServices,
  normalizeCustomerOffers,
} from './campaigns';

/**
 * Enterprise API Slice using RTK Query.
 * Handles base URL, automatic token attachment, endpoint compatibility,
 * and normalized response shapes across backend variants.
 * STRICTLY NO LOCALHOST.
 */
const rawBaseQuery = fetchBaseQuery({
  baseUrl: runtimeConfig.apiUrl,
  prepareHeaders: async (headers) => {
    const token = await platformStorage.getItemAsync('userToken');
    if (token && token.length > 20) {
      headers.set('authorization', `Bearer ${token}`);
    }
    const walletToken = await platformStorage.getItemAsync('wallet_token');
    const walletExpiresAt = Number((await platformStorage.getItemAsync('wallet_token_expires_at')) || '0');
    if (walletToken && walletExpiresAt > Date.now()) {
      headers.set('X-Wallet-Token', walletToken);
    }
    const zeroRateHeaders = getZeroRateRequestHeaders();
    Object.entries(zeroRateHeaders).forEach(([key, value]) => headers.set(key, value));
    return headers;
  },
});

const shouldTryFallback = (error: any) => {
  const status = error?.status;
  return status === 404 || status === 405;
};

const getBackendErrorCode = (error: any) =>
  error?.data?.error?.code ?? error?.data?.code ?? error?.error?.code ?? error?.code;

const shouldTryMutationFallback = (error: any) =>
  shouldTryFallback(error) || getBackendErrorCode(error) === 'provider_unavailable';

const normalizeCurrencyAmount = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.-]/g, '');
    const parsed = parseFloat(cleaned);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return 0;
};

const toArray = <T = any>(value: any): T[] => {
  if (Array.isArray(value)) {
    return value as T[];
  }
  return [];
};

const normalizeHomeData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const profile = source.profile ?? {};
  const legacyBalances = source.balances ?? profile.balances ?? {};
  const legacyYelloBucks = source.yelloBucks ?? {};
  const loyaltySource = normalizeLoyaltyPayload(source.loyalty ?? {}, legacyYelloBucks);

  // Keep only CVM-approved offer records; never invent IDs, titles, categories, or prices.
  const offers = normalizeCustomerOffers(toArray(source.offers));

  const categories = Array.from(
    new Set(offers.map((offer: any) => offer.category).filter(Boolean)),
  );

  const normalizedProfile = {
    ...profile,
    first_name: profile.first_name ?? profile.firstName ?? null,
    last_name: profile.last_name ?? profile.lastName ?? '',
    balances: {
      airtime: profile?.balances?.airtime ?? legacyBalances?.airtime ?? null,
      data: profile?.balances?.data ?? legacyBalances?.data ?? null,
    },
  };

  const normalizedLoyalty = {
    ...loyaltySource,
  };

  const normalizedGamification = normalizeGamificationPayload(source.gamification);

  return {
    profile: normalizedProfile,
    loyalty: normalizedLoyalty,
    gamification: normalizedGamification,
    hero_banners: toArray(source.hero_banners),
    offers,
    categories,
  };
};

const normalizeGamesData = (raw: any) => {
  return normalizeGamesPayload(raw);
};

const normalizeWalletData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const balances = source.balances ?? source.profile?.balances ?? {};
  const cards = toArray(source.cards).map((card: any, index: number) => {
    const rawNumber = typeof card?.number === 'string' ? card.number : '';
    const last4 = rawNumber.replace(/\D/g, '').slice(-4);
    const fallbackNumber = last4 ? `•••• •••• •••• ${last4}` : '•••• •••• •••• ••••';
    return {
      id: card?.id ?? `card-${index + 1}`,
      type: card?.type ?? 'Virtual Card',
      number: rawNumber || fallbackNumber,
      expiry: card?.expiry ?? '--/--',
      status: card?.status ?? 'ACTIVE',
    };
  });

  const transactions = toArray(source.transactions).map((tx: any, index: number) => {
    const description = tx?.description ?? tx?.merchant ?? 'Transaction';
    const parsedAmount = normalizeCurrencyAmount(tx?.amount);
    const hasNegativeSign = typeof tx?.amount === 'string' && tx.amount.includes('-');
    const amount = tx?.amount != null ? (hasNegativeSign ? -Math.abs(parsedAmount) : parsedAmount) : 0;
    const dateValue = tx?.date ?? new Date().toISOString();
    const safeDate = Number.isNaN(new Date(dateValue).getTime())
      ? new Date().toISOString()
      : new Date(dateValue).toISOString();
    return {
      id: tx?.id ?? `tx-${index + 1}`,
      description,
      type: tx?.type ?? 'wallet_activity',
      date: safeDate,
      amount,
    };
  });

  const walletBalance = normalizeCurrencyAmount(
    source.eMolaBalance ??
      source.emolaBalance ??
      source.emola_balance ??
      source.balance ??
      source.total_balance_mzn ??
      source.totalBalance,
  );
  const mkeshBalance = normalizeCurrencyAmount(
    source.mKeshBalance ?? source.mkeshBalance ?? source.mkesh_balance,
  );

  return {
    balance: walletBalance,
    eMolaBalance: walletBalance,
    mKeshBalance: mkeshBalance,
    airtimeBalance: normalizeCurrencyAmount(
      source.airtimeBalance ?? source.airtime_balance ?? balances.airtime,
    ),
    totalBalance: source.totalBalance ?? source.total_balance ?? 'MZN 0.00',
    cards,
    transactions,
  };
};

const normalizeTransactionsData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const rawTransactions = source.transactions ?? source.items ?? (Array.isArray(source) ? source : []);
  const transactions = toArray(rawTransactions).filter((tx: any) => {
    const id = tx?.id ?? tx?.transactionId ?? tx?.transaction_id;
    const description = tx?.description ?? tx?.detail ?? tx?.type;
    const date = tx?.created_at ?? tx?.createdAt ?? tx?.date;
    const amount = tx?.amount;
    const parsedAmount = typeof amount === 'number' ? amount : Number(String(amount ?? '').replace(/[^0-9.-]/g, ''));
    return id !== undefined && id !== null && String(id).trim() !== '' &&
      typeof description === 'string' && description.trim() !== '' &&
      date !== undefined && date !== null && !Number.isNaN(new Date(date).getTime()) &&
      amount !== undefined && amount !== null && String(amount).trim() !== '' && Number.isFinite(parsedAmount);
  });

  return {
    transactions: transactions.map((tx: any) => ({
      id: String(tx?.id ?? tx?.transactionId ?? tx?.transaction_id),
      description: tx?.description ?? tx?.detail ?? tx?.type,
      type: tx?.type,
      status: tx?.status ?? 'unknown',
      provider: tx?.provider,
      reference: tx?.reference ?? tx?.providerReference ?? tx?.provider_reference,
      mbcReference: tx?.mbcReference ?? tx?.mbc_reference,
      updatedAirtimeBalance: tx?.updatedAirtimeBalance ?? tx?.updated_airtime_balance ?? tx?.airtime_balance,
      date: tx?.created_at ?? tx?.createdAt ?? tx?.date,
      amount: normalizeCurrencyAmount(tx?.amount),
    })),
  };
};

const normalizeOffersData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const list = source.offers ?? source.trending;
  if (!Array.isArray(list)) {
    throw new Error('Invalid CVM offers response: offers must be an array.');
  }
  const offers = normalizeCustomerOffers(toArray(list))
    .filter((offer: any) => Boolean(offer?.id))
    .map((offer: any) => ({
      id: offer.id,
      title: offer?.customer_title ?? offer?.customer_display?.title ?? offer?.title ?? offer?.name,
      price: normalizeCurrencyAmount(offer?.price),
      category: offer?.category,
      image_url: offer?.image_url,
    }));

  const categories = Array.from(
    new Set(offers.map((offer: any) => offer.category).filter(Boolean)),
  );

  return { offers, categories };
};

const normalizeCvmMarketplace = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const rawList = source.offers ?? source.trending ?? (Array.isArray(source) ? source : undefined);
  if (!Array.isArray(rawList)) {
    throw new Error('Invalid CVM marketplace response: offers must be an array.');
  }
  const offers = normalizeCustomerOffers(toArray(rawList))
    .filter((offer: any) => Boolean(offer?.id))
    .map((offer: any) => ({
      ...offer,
      id: offer.id,
      title: offer?.customer_title ?? offer?.customer_display?.title ?? offer?.title ?? offer?.name,
      price: normalizeCurrencyAmount(offer?.price),
      category: offer?.category,
      image_url: offer?.image_url,
    }));

  const categories = Array.from(
    new Set(offers.map((offer: any) => offer.category).filter(Boolean)),
  );

  return {
    banners: toArray(source.banners ?? source.hero_banners),
    campaigns: toArray(source.campaigns),
    offers,
    categories,
  };
};

const normalizeBundlesData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const rawList = source.bundles ?? source.packages ?? source.packageList ?? (Array.isArray(source) ? source : []);
  const bundles = toArray(rawList)
    .filter((bundle: any) => {
      const id = bundle?.id ?? bundle?.packageRef ?? bundle?.package_ref ?? bundle?.reference;
      const title = bundle?.title ?? bundle?.description ?? bundle?.name;
      const amount = bundle?.amount ?? bundle?.price;
      return id !== undefined && id !== null && String(id).trim() !== '' &&
        typeof title === 'string' && title.trim() !== '' &&
        amount !== undefined && amount !== null && Number.isFinite(Number(amount)) && Number(amount) > 0;
    })
    .map((bundle: any) => ({
      id: String(bundle?.id ?? bundle?.packageRef ?? bundle?.package_ref ?? bundle?.reference),
      packageRef: Number(bundle?.packageRef ?? bundle?.package_ref ?? bundle?.reference ?? bundle?.id),
      title: bundle?.title ?? bundle?.description ?? bundle?.name,
      description: bundle?.description ?? bundle?.summary ?? bundle?.title ?? bundle?.name,
      amount: normalizeCurrencyAmount(bundle?.amount ?? bundle?.price),
      category: bundle?.category,
      duration: bundle?.duration ?? bundle?.validity,
      payment_methods: Array.isArray(bundle?.payment_methods) ? bundle.payment_methods : undefined,
    }));

  return {
    bundles,
    source: source.source ?? 'cvm',
  };
};

const normalizeUsageData = (raw: any) => {
  return normalizeUsagePayload(raw);
};

const normalizeNotificationsData = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const notifications = toArray(source.notifications)
    .filter((item: any) => {
      const id = item?.id;
      const content = item?.title ?? item?.body;
      return id !== undefined && id !== null && String(id).trim() !== '' &&
        typeof content === 'string' && content.trim() !== '';
    })
    .map((item: any) => ({
      id: String(item.id),
      title: item?.title ?? item?.body,
      body: item?.body ?? '',
      category: item?.category,
      created_at: item?.created_at,
      deep_link: item?.deep_link,
      is_read: item?.is_read,
      priority: item?.priority,
    }));

  return {
    notifications,
    unread_count:
      Number.isFinite(Number(source.unread_count))
        ? Number(source.unread_count)
        : notifications.filter((item: any) => item.is_read === false).length,
    next_cursor: source.next_cursor ?? null,
  };
};

const normalizeEndpointData = (endpointName: string, raw: any) => {
  switch (endpointName) {
    case 'getHomeData':
      return normalizeHomeData(raw);
    case 'getWalletData':
    case 'getEMolaWallet':
      return normalizeWalletData(raw);
    case 'getOffersData':
      return normalizeOffersData(raw);
    case 'getCvmMarketplace':
      return normalizeCvmMarketplace(raw);
    case 'getStorePackageCatalog':
      return {
        packages: normalizeCustomerBundleCatalog(raw),
        services: normalizeInformationOnlyServices(raw),
      };
    case 'getUsageData':
      return normalizeUsageData(raw);
    case 'getNotifications':
      return normalizeNotificationsData(raw);
    case 'getGamesData':
      return normalizeGamesData(raw);
    case 'getCampaignsData':
      return normalizeCampaignFeed(raw);
    case 'getBundlesData':
      return normalizeBundlesData(raw);
    case 'getTransactions':
      return normalizeTransactionsData(raw);
    default:
      return raw?.data ?? raw;
  }
};

const captureBillingMode = async (result: any) => {
  const billingMode = result?.meta?.response?.headers?.get?.('x-tmcel-billing');
  if (billingMode) {
    await platformStorage.setItemAsync('tmcel_billing_mode', String(billingMode));
    await platformStorage.setItemAsync('tmcel_billing_last_seen_at', new Date().toISOString());
    logger.log('Billing mode observed', { billingMode });
  }
};

const executeRequest = async (args: any, api: any, extraOptions: any) => {
  let result = await rawBaseQuery(args, api, extraOptions);
  await captureBillingMode(result);

  if (result.error && result.error.status === 401) {
    const refreshed = await refreshAuthSession();
    if (refreshed?.accessToken) {
      result = await rawBaseQuery(args, api, extraOptions);
      await captureBillingMode(result);
    }

    if (result.error && result.error.status === 401) {
      logger.warn('Unauthorized request. Clearing stale session.');
      await invalidateAuthSession();
      if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
      }
    }
  }

  return result;
};

const queryWithFallback = async (
  paths: string[],
  api: any,
  extraOptions: any,
  endpointName: string,
) => {
  const reportFailure = (failure: { status?: unknown; originalStatus?: unknown }) => {
    const diagnostic = describeFeedFailure(runtimeConfig.profile, endpointName, failure);
    if (diagnostic) console.warn('[mobile] CVM feed failed', diagnostic);
  };
  let lastResult: any = null;
  for (let index = 0; index < paths.length; index += 1) {
    let result;
    try {
      result = await executeRequest(paths[index], api, extraOptions);
    } catch (error) {
      reportFailure({});
      throw error;
    }
    if (result.error) reportFailure(result.error);
    lastResult = result;
    if (!result.error || !shouldTryFallback(result.error) || index === paths.length - 1) {
      if (result.data !== undefined) {
        try {
          return { data: { data: normalizeEndpointData(endpointName, result.data) } };
        } catch (error: any) {
          reportFailure({ status: 'CUSTOM_ERROR', originalStatus: result.meta?.response?.status });
          return {
            error: {
              status: 'CUSTOM_ERROR',
              error: 'The server returned an invalid customer-feed response.',
              data: { code: 'invalid_feed_contract', message: String(error?.message ?? 'Invalid feed contract.') },
            },
          };
        }
      }
      return result;
    }
  }
  return lastResult;
};

const mutationWithFallback = async (
  configs: Array<{ url: string; method: string; body?: any; headers?: Record<string, string> }>,
  api: any,
  extraOptions: any,
) => {
  let lastResult: any = null;
  for (let index = 0; index < configs.length; index += 1) {
    const result = await executeRequest(configs[index], api, extraOptions);
    lastResult = result;
    if (!result.error || !shouldTryMutationFallback(result.error) || index === configs.length - 1) {
      // If every compatible route is missing, surface a contract error instead of
      // a generic final 404 so spend screens can show an actionable message.
      if (result.error && shouldTryFallback(result.error) && index === configs.length - 1) {
        return {
          error: {
            ...result.error,
            data: {
              error: {
                code: 'route_unavailable',
                message: 'This money-movement route is not available on the current CVM host.',
              },
            },
          },
        };
      }
      return result;
    }
  }
  return lastResult;
};

export const apiSlice = createApi({
  reducerPath: 'api',
  baseQuery: executeRequest,
  tagTypes: ['Home', 'Wallet', 'Shop', 'Notifications', 'Games', 'Campaigns', 'Transactions', 'CampaignActionAttempts'],
  endpoints: (builder) => ({
    getHomeData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/home', '/api/home'],
          api,
          extraOptions,
          'getHomeData',
        ),
      providesTags: ['Home'],
    }),
    getWalletData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/wallet', '/api/wallet'],
          api,
          extraOptions,
          'getWalletData',
        ),
      providesTags: ['Wallet'],
    }),
    getOffersData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          CUSTOMER_OFFERS_FEED_PATHS,
          api,
          extraOptions,
          'getOffersData',
        ),
      providesTags: ['Shop'],
    }),
    getCampaignsData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          CUSTOMER_CAMPAIGNS_FEED_PATHS,
          api,
          extraOptions,
          'getCampaignsData',
        ),
      providesTags: ['Campaigns'],
    }),
    getStorePackageCatalog: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          STORE_PACKAGE_CATALOG_PATHS,
          api,
          extraOptions,
          'getStorePackageCatalog',
        ),
      providesTags: ['Shop'],
    }),
    createCampaignActionAttempt: builder.mutation<any, { campaign_id?: number; offer_id?: number; idempotency_key: string }>({
      query: (body) => ({
        url: '/api/v1/mobile/v1/campaign-action-attempts',
        method: 'POST',
        body,
      }),
      invalidatesTags: ['CampaignActionAttempts'],
    }),
    updateCampaignActionAttempt: builder.mutation<any, { attemptId: string; status: 'handoff_requested' | 'handoff_failed' }>({
      query: ({ attemptId, status }) => ({
        url: `/api/v1/mobile/v1/campaign-action-attempts/${encodeURIComponent(attemptId)}`,
        method: 'PATCH',
        body: { status },
      }),
      invalidatesTags: ['CampaignActionAttempts'],
    }),
    getBundlesData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/bundles'],
          api,
          extraOptions,
          'getBundlesData',
        ),
      providesTags: ['Shop'],
    }),
    getGamesData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/games', '/api/v1/mobile/v1/home'],
          api,
          extraOptions,
          'getGamesData',
        ),
      providesTags: ['Games'],
    }),
    toggleCardFreeze: builder.mutation<any, { freeze: boolean }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/wallet/card/toggle-freeze', method: 'POST', body },
            { url: '/api/wallet/card/toggle-freeze', method: 'POST', body },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet'],
    }),
    p2pTransfer: builder.mutation<any, { receiver_msisdn: string; amount: number; payment_provider?: 'emola' | 'mkesh' | 'millennium_izi' }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/wallet/p2p', method: 'POST', body },
            { url: '/api/wallet/p2p', method: 'POST', body },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet'],
    }),
    playGame: builder.mutation<any, { game_id: number | string }>({
      queryFn: ({ game_id }, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: `/api/v1/mobile/v1/games/${game_id}/play`, method: 'POST' },
            { url: `/api/games/${game_id}/play`, method: 'POST' },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Home', 'Wallet', 'Games'],
    }),
    redeemOffer: builder.mutation<any, { item_id: number }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/wallet/redeem', method: 'POST', body },
            { url: '/api/wallet/redeem', method: 'POST', body },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet', 'Home', 'Shop'],
    }),
    purchaseCampaignOffer: builder.mutation<any, any>({
      queryFn: (body: any, api, extraOptions) => {
        const { wallet_token: walletToken, ...purchaseBody } = body;
        const headers = typeof walletToken === 'string' && walletToken.length > 0
          ? { 'X-Wallet-Token': walletToken }
          : undefined;

        return mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/offers/purchase', method: 'POST', body: purchaseBody, headers },
            { url: '/api/offers/purchase', method: 'POST', body: purchaseBody, headers },
          ],
          api,
          extraOptions,
        );
      },
      invalidatesTags: ['Wallet', 'Home', 'Shop', 'Campaigns', 'Transactions'],
    }),
    getUsageData: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/mymtn/usage', '/api/mymtn/usage'],
          api,
          extraOptions,
          'getUsageData',
        ),
    }),
    getNotifications: builder.query<any, { limit?: number; cursor?: string | null; unread_only?: boolean } | void>({
      queryFn: (arg, api, extraOptions) => {
        const normalizedArg = (arg ?? {}) as { limit?: number; cursor?: string | null; unread_only?: boolean };
        const limit = normalizedArg.limit ?? 20;
        const cursor = normalizedArg.cursor ? `&cursor=${encodeURIComponent(normalizedArg.cursor)}` : '';
        const unreadOnly =
          typeof normalizedArg.unread_only === 'boolean'
            ? `&unread_only=${normalizedArg.unread_only ? 'true' : 'false'}`
            : '';
        return queryWithFallback(
          [`/api/v1/mobile/v1/notifications?limit=${limit}${cursor}${unreadOnly}`],
          api,
          extraOptions,
          'getNotifications',
        );
      },
      providesTags: ['Notifications'],
    }),
    markNotificationsRead: builder.mutation<any, { ids: string[] }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [{ url: '/api/v1/mobile/v1/notifications/read', method: 'POST', body }],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Notifications'],
    }),
    markAllNotificationsRead: builder.mutation<any, void>({
      queryFn: (_body, api, extraOptions) =>
        mutationWithFallback(
          [{ url: '/api/v1/mobile/v1/notifications/read-all', method: 'POST', body: {} }],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Notifications'],
    }),
    getEMolaWallet: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/emola/wallet', '/api/v1/mobile/v1/wallet', '/api/emola/wallet', '/api/wallet'],
          api,
          extraOptions,
          'getEMolaWallet',
        ),
      providesTags: ['Wallet'],
    }),
    initiateTransfer: builder.mutation<any, { recipient_msisdn: string; amount: number; payment_provider?: 'emola' | 'mkesh' | 'millennium_izi' }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/emola/transfer', method: 'POST', body },
            { url: '/api/v1/mobile/v1/wallet/p2p', method: 'POST', body: { receiver_msisdn: body.recipient_msisdn, amount: body.amount, payment_provider: body.payment_provider } },
            { url: '/api/emola/transfer', method: 'POST', body },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet', 'Home'],
    }),
    buyAirtime: builder.mutation<any, any>({
      queryFn: (body: any, api, extraOptions) => {
        const { wallet_token: walletToken, ...purchaseBody } = body;
        const headers = typeof walletToken === 'string' && walletToken.length > 0
          ? { 'X-Wallet-Token': walletToken }
          : undefined;

        return mutationWithFallback(
          [
            // Current CVM UAT accepts provider-aware airtime purchases on this compatibility route.
            { url: '/api/v1/mobile/v1/emola/airtime', method: 'POST', body: purchaseBody, headers },
            { url: '/api/v1/mobile/v1/airtime/purchase', method: 'POST', body: purchaseBody, headers },
            { url: '/api/v1/mobile/v1/payments/mkesh/debit', method: 'POST', body: purchaseBody, headers },
            { url: '/api/v1/mobile/v1/payment/airtime', method: 'POST', body: purchaseBody, headers },
            { url: '/api/emola/airtime', method: 'POST', body: purchaseBody, headers },
          ],
          api,
          extraOptions,
        );
      },
      invalidatesTags: ['Wallet', 'Home', 'Transactions'],
    }),
    getAirtimeBalance: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/airtime/balance'],
          api,
          extraOptions,
          'getWalletData',
        ),
      providesTags: ['Wallet'],
    }),
    getTransactions: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          ['/api/v1/mobile/v1/transactions', '/api/transactions'],
          api,
          extraOptions,
          'getTransactions',
        ),
      providesTags: ['Transactions'],
    }),
    transferAirtime: builder.mutation<any, { recipient_msisdn: string; amount: number; idempotency_key: string }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [{ url: '/api/v1/mobile/v1/airtime/transfers', method: 'POST', body }],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet', 'Home', 'Transactions'],
    }),
    getAirtimeTransferStatus: builder.query<any, { transactionId: string }>({
      queryFn: ({ transactionId }, api, extraOptions) =>
        queryWithFallback(
          [`/api/v1/mobile/v1/airtime/transfers/${transactionId}`],
          api,
          extraOptions,
          'getTransactionStatus',
        ),
      providesTags: ['Transactions'],
    }),
    payBill: builder.mutation<any, { biller_code: string; amount: number; reference: string; payment_provider?: 'emola' | 'mkesh' | 'millennium_izi' }>({
      queryFn: (body, api, extraOptions) =>
        mutationWithFallback(
          [
            { url: '/api/v1/mobile/v1/payment/bill-pay', method: 'POST', body },
            { url: '/api/v1/mobile/v1/emola/bill-pay', method: 'POST', body },
            { url: '/api/emola/bill-pay', method: 'POST', body },
          ],
          api,
          extraOptions,
        ),
      invalidatesTags: ['Wallet', 'Home'],
    }),
    getTransactionStatus: builder.query<any, { transactionId: string }>({
      queryFn: ({ transactionId }, api, extraOptions) =>
        queryWithFallback(
          [
            `/api/v1/mobile/v1/transactions/${transactionId}`,
            `/api/v1/mobile/v1/transactions/${transactionId}/status`,
            `/api/transactions/${transactionId}/status`,
          ],
          api,
          extraOptions,
          'getTransactionStatus',
        ),
      providesTags: ['Transactions'],
    }),
    getCvmMarketplace: builder.query<any, void>({
      queryFn: (_arg, api, extraOptions) =>
        queryWithFallback(
          CUSTOMER_OFFERS_FEED_PATHS,
          api,
          extraOptions,
          'getCvmMarketplace',
        ),
      providesTags: ['Shop', 'Campaigns'],
    }),
  }),
});

export const { 
  useGetHomeDataQuery, 
  useGetWalletDataQuery, 
  useGetOffersDataQuery,
  useGetCampaignsDataQuery,
  useGetStorePackageCatalogQuery,
  useCreateCampaignActionAttemptMutation,
  useUpdateCampaignActionAttemptMutation,
  useGetBundlesDataQuery,
  useGetGamesDataQuery,
  useToggleCardFreezeMutation,
  useP2pTransferMutation,
  usePlayGameMutation,
  useGetUsageDataQuery,
  useRedeemOfferMutation,
  usePurchaseCampaignOfferMutation,
  useGetNotificationsQuery,
  useLazyGetNotificationsQuery,
  useMarkNotificationsReadMutation,
  useMarkAllNotificationsReadMutation,
  useGetEMolaWalletQuery,
  useInitiateTransferMutation,
  useBuyAirtimeMutation,
  useGetAirtimeBalanceQuery,
  useGetTransactionsQuery,
  useTransferAirtimeMutation,
  useLazyGetAirtimeTransferStatusQuery,
  usePayBillMutation,
  useGetTransactionStatusQuery,
  useLazyGetTransactionStatusQuery,
  useGetCvmMarketplaceQuery,
} = apiSlice;
