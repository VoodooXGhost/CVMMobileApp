import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  SafeAreaView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Image,
  Modal,
  RefreshControl,
  Platform,
  AppState,
} from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { MotiView } from 'moti';
import { useAuth } from '../services/auth.context';
import { 
  Star, 
  ChevronRight, 
  Bell, 
  Search, 
} from 'lucide-react-native';
import {
  useGetHomeDataQuery,
  useGetAirtimeBalanceQuery,
  useGetCampaignsDataQuery,
  useGetCvmMarketplaceQuery,
  useLazyGetNotificationsQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationsReadMutation,
} from '../services/apiSlice';
import { useNavigation } from '@react-navigation/native';
import { shouldTrackImpression, track } from '../services/analytics';
import { useI18n } from '../services/i18n';
import { formatMznCurrency, formatOfferPrice } from '../services/formatters';
import { getAuthoritativeAirtimeBalance, getAuthoritativeDataBalance, requestTmcelSelfServiceMenu } from '../services/balances';
import { platformStorage } from '../services/storage';
import {
  CampaignItem,
  applyCustomerLocalization,
  getCampaignFeedState,
  makeCustomerItemsReadOnly,
  loadCampaignFavorites,
  getNormalizedCampaignItems,
  resolveCustomerMarketplaceOffers,
  filterCustomerItemsByCategory,
  translateCampaignCategory,
  formatCampaignExpiry,
  shouldShowMarketplacePicks,
  saveCampaignFavorites,
  normalizeOfferAsCampaignItem,
  shouldTreatCustomerFeedAsStale,
  resolveCurrentCustomerActionItem,
} from '../services/campaigns';
import { useCampaignUssdAction } from '../hooks/useCampaignUssdAction';
import CampaignDetailModal from '../components/CampaignDetailModal';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useWindowSizeClass } from '../hooks/useWindowSizeClass';
import { getResponsiveLayout, getResponsiveSpacing } from '../theme/responsive';

/**
 * HomeScreen Component
 * 
 * Dashboard with fresh authoritative carrier balances when available and CVM banners.
 */
const HomeScreen = () => {
  const { language, t } = useI18n();
  const { user } = useAuth();
  const navigation = useNavigation<any>();
  const isFocused = useIsFocused();
  const { data: response, isLoading, isFetching, error, refetch } = useGetHomeDataQuery();
  const { data: airtimeBalanceResponse, isFetching: isAirtimeBalanceFetching, refetch: refetchAirtimeBalance } = useGetAirtimeBalanceQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const {
    data: marketplaceResponse,
    isFetching: isMarketplaceFetching,
    error: marketplaceError,
    refetch: refetchMarketplace,
  } = useGetCvmMarketplaceQuery();
  const { data: campaignResponse, isFetching: isCampaignsFetching, error: campaignError, refetch: refetchCampaigns } = useGetCampaignsDataQuery();
  const [activeCategory, setActiveCategory] = useState('all');
  const [offerSearchQuery, setOfferSearchQuery] = useState('');
  const [searchVisible, setSearchVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [campaignActionVisible, setCampaignActionVisible] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignItem | null>(null);
  const handleCampaignCustomerAction = useCampaignUssdAction('home');
  const [campaignFilter, setCampaignFilter] = useState('all');
  const [campaignFavorites, setCampaignFavoritesState] = useState<Record<string, boolean>>({});
  const [marketingEnabled, setMarketingEnabled] = useState(true);
  const [campaignEnabled, setCampaignEnabled] = useState(true);
  const [notifCursor, setNotifCursor] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [isNotifRefreshing, setIsNotifRefreshing] = useState(false);
  const [isNotifLoading, setIsNotifLoading] = useState(false);
  const [notifImpressionIds, setNotifImpressionIds] = useState<Record<string, boolean>>({});

  // Revalidate account-scoped customer actions whenever Home returns to the foreground.
  const refreshCustomerFeeds = useCallback(() => {
    void refetch();
    void refetchAirtimeBalance();
    void refetchCampaigns();
    void refetchMarketplace();
  }, [refetch, refetchAirtimeBalance, refetchCampaigns, refetchMarketplace]);

  useFocusEffect(useCallback(() => {
    refreshCustomerFeeds();
  }, [refreshCustomerFeeds]));

  const appState = useRef(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const resumed = appState.current !== 'active' && nextState === 'active';
      appState.current = nextState;
      if (resumed && isFocused) refreshCustomerFeeds();
    });
    return () => subscription.remove();
  }, [isFocused, refreshCustomerFeeds]);
  
  const { ss, rs } = useResponsiveScale();
  const { sizeClass } = useWindowSizeClass();
  const layout = getResponsiveLayout(sizeClass);
  const spacing = getResponsiveSpacing(sizeClass);

  // Load the inbox on demand so it does not compete with Home's first useful content.
  const [getNotifications, {
    data: notificationResponse,
    isFetching: isFetchingNotifications,
  }] = useLazyGetNotificationsQuery();
  const [markNotificationsRead, { isLoading: isMarkingRead }] = useMarkNotificationsReadMutation();
  const [markAllNotificationsRead, { isLoading: isMarkingAllRead }] = useMarkAllNotificationsReadMutation();

  useEffect(() => {
    track('screen_view', { name: 'home' }, { screen: 'home' });
  }, []);

  const homeData = response?.data || {};
  const { profile } = homeData;
  const campaignsAreStale = shouldTreatCustomerFeedAsStale(
    Boolean(campaignResponse), isCampaignsFetching, Boolean(campaignError),
  );
  const normalizedCampaigns = getNormalizedCampaignItems(campaignResponse)
    .map((item) => applyCustomerLocalization(item, language));
  const campaigns = campaignsAreStale
    ? makeCustomerItemsReadOnly(normalizedCampaigns)
    : normalizedCampaigns;
  const resolvedAirtimeBalance = getAuthoritativeAirtimeBalance(airtimeBalanceResponse);
  const resolvedDataBalance = getAuthoritativeDataBalance(airtimeBalanceResponse);
  const offersAreStale = shouldTreatCustomerFeedAsStale(
    Boolean(marketplaceResponse), isMarketplaceFetching, Boolean(marketplaceError),
  );
  const normalizedOffers = resolveCustomerMarketplaceOffers(marketplaceResponse)
    .map((item) => applyCustomerLocalization(item, language));
  const safeOffers = offersAreStale
    ? makeCustomerItemsReadOnly(normalizedOffers)
    : normalizedOffers;
  const selectedCampaignForDetails = resolveCurrentCustomerActionItem(
    selectedCampaign,
    [...campaigns, ...safeOffers.map((offer) => normalizeOfferAsCampaignItem(offer))],
    selectedCampaign?.item_kind === 'offer' ? offersAreStale : campaignsAreStale,
  );
  const safeCategories = Array.from(new Set(safeOffers.map((offer) => offer.category).filter(Boolean)));
  const allCategoryLabel = t('common.all', 'All');
  const offerCategoryOptions = [
    { key: 'all', label: allCategoryLabel },
    ...safeCategories.map((category: string) => ({
      key: category.toLowerCase(),
      label: translateCampaignCategory(category, t),
    })),
  ];
  const filteredOffers = filterCustomerItemsByCategory(safeOffers, activeCategory);
  const normalizedOfferSearch = offerSearchQuery.trim().toLowerCase();
  const searchableOffers = filteredOffers.filter((offer: any) =>
    [offer.title, offer.description, offer.benefit]
      .some((value) => String(value ?? '').toLowerCase().includes(normalizedOfferSearch)),
  );

  const openOfferDetails = (offer: any, placement: string) => {
    track('offer_click', { item_id: offer.id, placement }, { screen: 'home', placement });
    track('campaign_details_open', { offer_id: offer.id, category: offer.category }, { screen: 'home', placement });
    setSelectedCampaign(normalizeOfferAsCampaignItem(offer));
    setSearchVisible(false);
    setCampaignActionVisible(true);
  };
  
  const loadNotificationPreferences = async () => {
    const marketing = await platformStorage.getItemAsync('notif_marketing_enabled');
    const campaign = await platformStorage.getItemAsync('notif_campaign_enabled');
    if (marketing != null) setMarketingEnabled(marketing === 'true');
    if (campaign != null) setCampaignEnabled(campaign === 'true');
  };

  const persistNotificationCursorAndSeen = async (nextCursor?: string | null) => {
    await platformStorage.setItemAsync('notifications_last_seen_at', new Date().toISOString());
    if (nextCursor != null) {
      await platformStorage.setItemAsync('notifications_last_cursor', String(nextCursor));
    }
  };

  useEffect(() => {
    safeOffers.slice(0, 3).forEach((offer: any) => {
      if (shouldTrackImpression(offer.id, 'home_marketplace_picks')) {
        track(
          'offer_impression',
          { item_id: offer.id, placement: 'home_marketplace_picks', category: offer.category },
          { screen: 'home', placement: 'home_marketplace_picks' },
        );
      }
    });
  }, [activeCategory, safeOffers]);

  useEffect(() => {
    loadNotificationPreferences();
  }, []);

  useEffect(() => {
    loadCampaignFavorites().then(setCampaignFavoritesState);
  }, []);

  useEffect(() => {
    if (!notificationResponse?.data) return;
    const payload = notificationResponse.data;
    const incoming = Array.isArray(payload.notifications) ? payload.notifications : [];
    setNotifications((prev) => {
      const merged = notifCursor ? [...prev, ...incoming] : incoming;
      const dedupMap = new Map<string, any>();
      merged.forEach((item: any) => dedupMap.set(String(item.id), item));
      return Array.from(dedupMap.values()).sort(
        (a: any, b: any) =>
          new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
      );
    });
    setNotificationError(null);
    persistNotificationCursorAndSeen(payload.next_cursor ?? null);
  }, [notificationResponse, notifCursor]);

  const filteredNotifications = notifications.filter((item: any) => {
    if (item.category === 'marketing' && !marketingEnabled) return false;
    if (item.category === 'campaign' && !campaignEnabled) return false;
    return true;
  });

  const campaignCategories = Array.from(new Set(campaigns.map((item) => item.category).filter(Boolean)));
  const visibleCampaigns = campaigns.filter((item) => {
    if (campaignFilter === 'all') return true;
    if (campaignFilter === 'saved') return Boolean(campaignFavorites[item.id] ?? item.saved);
    return item.category === campaignFilter;
  });
  const campaignFeedState = getCampaignFeedState({
    isFetching: isCampaignsFetching,
    isError: Boolean(campaignError),
    hasCachedData: Boolean(campaignResponse),
    itemCount: visibleCampaigns.length,
  });

  const unreadVisibleCount = filteredNotifications.filter((item: any) => !item.is_read).length;

  const handleOpenNotifications = async () => {
    track('notification_bell_open', {}, { screen: 'home', placement: 'header_bell' });
    setNotificationsVisible(true);
    setNotifCursor(null);
    setNotifications([]);
    setNotificationError(null);
    setIsNotifLoading(true);
    try {
      await getNotifications({ limit: 20, cursor: null, unread_only: false }).unwrap();
    } catch (_error) {
      setNotificationError(t('home.notificationsLoadError', 'Unable to load notifications right now.'));
    } finally {
      setIsNotifLoading(false);
    }
  };

  const handleRefreshNotifications = async () => {
    setIsNotifRefreshing(true);
    setNotifCursor(null);
    setNotifications([]);
    setNotificationError(null);
    try {
      await getNotifications({ limit: 20, cursor: null, unread_only: false }).unwrap();
    } catch (_error) {
      setNotificationError(t('home.notificationsLoadError', 'Unable to load notifications right now.'));
    } finally {
      setIsNotifRefreshing(false);
    }
  };

  const handleLoadMoreNotifications = async () => {
    if (isFetchingNotifications || !notificationResponse?.data?.next_cursor) return;
    const cursor = String(notificationResponse.data.next_cursor);
    setNotifCursor(cursor);
    try {
      await getNotifications({ limit: 20, cursor, unread_only: false }).unwrap();
    } catch (_error) {
      setNotificationError(t('home.notificationsLoadError', 'Unable to load notifications right now.'));
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await markAllNotificationsRead().unwrap();
      setNotifications((prev) => prev.map((item: any) => ({ ...item, is_read: true })));
      track('notification_mark_all_read', {}, { screen: 'home', placement: 'notification_modal' });
    } catch (_error) {
      setNotificationError(t('home.notificationsMarkReadError', 'Unable to mark notifications as read.'));
    }
  };

  const handleNotificationPress = async (item: any) => {
    track(
      'notification_click',
      { item_id: item.id, category: item.category, deep_link: item.deep_link ?? null },
      { screen: 'home', placement: 'notification_modal' },
    );
    if (!item.is_read) {
      try {
        await markNotificationsRead({ ids: [String(item.id)] }).unwrap();
        setNotifications((prev) =>
          prev.map((current: any) =>
            String(current.id) === String(item.id) ? { ...current, is_read: true } : current,
          ),
        );
        track(
          'notification_mark_read',
          { item_id: item.id, category: item.category },
          { screen: 'home', placement: 'notification_modal' },
        );
      } catch (_error) {
        setNotificationError(t('home.notificationsMarkReadError', 'Unable to mark notifications as read.'));
      }
    }
  };

  const toggleCampaignFavorite = async (campaign: CampaignItem) => {
    const nextValue = !(campaignFavorites[campaign.id] ?? campaign.saved);
    const nextFavorites = { ...campaignFavorites, [campaign.id]: nextValue };
    setCampaignFavoritesState(nextFavorites);
    await saveCampaignFavorites(nextFavorites);
    track(
      nextValue ? 'campaign_save' : 'campaign_unsave',
      { campaign_id: campaign.id, category: campaign.category },
      { screen: 'home', placement: 'campaign_feed' },
    );
  };

  const openCampaignDetails = (campaign: CampaignItem) => {
    setSelectedCampaign(campaign);
    setCampaignActionVisible(true);
    track(
      'campaign_details_open',
      { campaign_id: campaign.id, category: campaign.category },
      { screen: 'home', placement: 'campaign_feed' },
    );
  };

  useEffect(() => {
    if (!notificationsVisible) return;
    filteredNotifications.forEach((item: any) => {
      if (!notifImpressionIds[item.id]) {
        track(
          'notification_impression',
          { item_id: item.id, category: item.category, is_read: item.is_read },
          { screen: 'home', placement: 'notification_modal' },
        );
        setNotifImpressionIds((prev) => ({ ...prev, [item.id]: true }));
      }
    });
  }, [notificationsVisible, filteredNotifications, notifImpressionIds]);

  useEffect(() => {
    visibleCampaigns.slice(0, 6).forEach((item: CampaignItem) => {
      if (shouldTrackImpression(item.id, 'home_campaign_feed')) {
        track(
          'campaign_impression',
          { campaign_id: item.id, category: item.category },
          { screen: 'home', placement: 'campaign_feed' },
        );
      }
    });
  }, [visibleCampaigns]);

  if (isLoading) {
    return (
      <View className="flex-1 justify-center items-center bg-surface">
        <ActivityIndicator size="large" color="#111316" />
      </View>
    );
  }

  if (error) {
    return (
      <View className="flex-1 justify-center items-center bg-surface px-lg">
        <Text style={{ fontSize: ss(16) }} className="font-body text-on-surface text-center">
          {t('home.dashboardLoadError', 'Unable to load your dashboard. Check your connection and try again.')}
        </Text>
        {/* Keep Home recoverable after a temporary CVM/network outage. */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('home.retryDashboard', 'Retry dashboard')}
          accessibilityState={{ disabled: isFetching }}
          disabled={isFetching}
          onPress={() => void refetch()}
          style={{ minHeight: 48, minWidth: 120, justifyContent: 'center', alignItems: 'center' }}
          className="mt-md rounded-full bg-primary px-lg"
        >
          <Text className="font-label font-bold text-on-primary">{isFetching ? t('home.balanceLoading', 'Loading balance...') : t('common.retry', 'Retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-surface">
      {/* Custom Header */}
      <View style={{ height: layout.headerHeight }} className="flex-row items-center justify-between px-md bg-surface">
        <View className="flex-row items-center gap-[10px]">
          <Image source={require('../../TmcelLogo.png')} style={{ width: layout.logoWidth, height: layout.logoHeight }} resizeMode="contain" />
        </View>
        <View className="flex-row gap-16">
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('home.searchOffers', 'Search offers')} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }} className="relative" onPress={() => setSearchVisible(true)}>
            <Search size={rs(20)} color="#1a1c1c" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('home.notificationsCardTitle', 'Notifications')} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }} className="relative" onPress={handleOpenNotifications}>
            <Bell size={rs(20)} color="#1a1c1c" />
            {unreadVisibleCount > 0 ? <View className="absolute -top-[2px] -right-[2px] w-2 h-2 rounded-full bg-error border-2 border-surface" /> : null}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView 
        contentContainerStyle={{ padding: spacing.md, paddingBottom: layout.tabBarHeight + spacing.xl }}
        showsVerticalScrollIndicator={false}
      >
        {/* Welcome Section */}
        <MotiView
          from={{ opacity: 0, translateY: -10 }}
          animate={{ opacity: 1, translateY: 0 }}
          transition={{ type: 'timing', duration: 400 }}
          className="mb-lg"
        >
          <Text style={{ fontSize: ss(16) }} className="font-body text-on-surface-variant opacity-60 leading-[26px]">
            {profile?.first_name
              ? `${t('home.greetingPrefix', 'Olá')}, ${profile.first_name}`
              : t('home.greetingPrefix', 'Olá')}
          </Text>
          <Text style={{ fontSize: ss(24) }} className="font-headline mt-1 font-bold">
            {t('home.dayAtGlance', 'Your day at a glance')}
          </Text>
        </MotiView>

        {/* FR-1.1 Glance Card (Balances) */}
        <MotiView
          from={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', damping: 15, delay: 50 }}
          className="bg-surface-container-lowest rounded-xl p-md shadow-sm mb-md"
        >
          <View className="flex-row justify-between mb-sm">
            <Text style={{ fontSize: ss(12) }} className="font-label font-black text-on-surface-variant">
              {t('home.myBalances', 'MY BALANCES')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('common.refresh', 'Refresh')}
              onPress={() => { void refetch(); void refetchAirtimeBalance(); }}
              style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 }}
            >
              <Text style={{ fontSize: ss(12) }} className="font-label color-[#111316]">
                {t('common.refresh', 'Refresh')}
              </Text>
            </TouchableOpacity>
          </View>
          
          <View className="flex-row items-center justify-between mb-md">
            <View className="flex-1 items-center">
              <Text style={{ fontSize: ss(20) }} className="font-black text-on-surface font-display">
                {resolvedAirtimeBalance !== null
                  ? formatMznCurrency(resolvedAirtimeBalance, language)
                  : isAirtimeBalanceFetching
                    ? t('home.balanceLoading', 'Loading balance...')
                    : t('home.balanceUnavailable', 'Balance unavailable')}
              </Text>
              <Text style={{ fontSize: ss(10) }} className="font-caption font-bold text-on-surface-variant mt-1 uppercase">
                {t('home.airtime', 'Airtime')}
              </Text>
            </View>
            <View className="w-[1px] h-[30px] bg-outline-variant" />
            <View className="flex-1 items-center">
              <Text style={{ fontSize: ss(20) }} className="font-black text-on-surface font-display">
                {resolvedDataBalance ?? t('home.balanceUnavailable', 'Balance unavailable')}
              </Text>
              <Text style={{ fontSize: ss(10) }} className="font-caption font-bold text-on-surface-variant mt-1 uppercase">
                {t('home.data', 'Data')}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t('home.checkViaUssd', 'Open Tmcel USSD menu to check balance')}
            style={{ minHeight: 48, justifyContent: 'center', marginBottom: spacing.sm }}
            className="rounded-xl border border-outline-variant bg-surface-container-high px-md"
            onPress={() => requestTmcelSelfServiceMenu(t)}
          >
            <Text style={{ fontSize: ss(12) }} className="font-label font-bold text-on-surface text-center">
              {t('home.checkViaUssd', 'Open Tmcel USSD menu to check balance')} (*123#)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={{ minHeight: layout.buttonHeight }} className="bg-cta-primary-bg flex-row items-center justify-center rounded-xl gap-2 shadow-sm active:opacity-90" onPress={() => navigation.navigate('Wallet')}>
            <Text style={{ fontSize: ss(12) }} className="font-label text-[#111316] font-black uppercase">
              {t('home.openServices', 'OPEN SERVICES')}
            </Text>
            <ChevronRight size={rs(16)} color="#111316" />
          </TouchableOpacity>
        </MotiView>

        {/* Notification Inbox Entry */}
        <MotiView
          from={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', damping: 15, delay: 120 }}
          className="bg-surface-container-lowest p-md rounded-xl shadow-sm mb-lg border border-outline-variant"
        >
          <TouchableOpacity
            className="flex-row items-center"
            onPress={handleOpenNotifications}
            activeOpacity={0.85}
          >
            <View style={{ width: rs(44), height: rs(44) }} className="rounded-full bg-primary-container justify-center items-center relative">
              <Bell size={rs(20)} color="#111316" />
              {unreadVisibleCount > 0 ? <View className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-error border-2 border-surface" /> : null}
            </View>
            <View className="flex-1 ml-3">
              <Text style={{ fontSize: ss(16) }} className="font-title text-on-surface font-semibold">
                {t('home.notificationsCardTitle', 'Notifications')}
              </Text>
              <Text style={{ fontSize: ss(12) }} className="font-label text-on-surface-variant opacity-70 mt-0.5">
                {unreadVisibleCount > 0
                  ? t('home.notificationsUnreadCount', '{count} unread update').replace('{count}', String(unreadVisibleCount))
                  : t('home.notificationsNoUnread', 'No unread CVM notifications yet.')}
              </Text>
            </View>
            <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-black uppercase">
              {t('home.notificationsOpen', 'Open')}
            </Text>
          </TouchableOpacity>
        </MotiView>

        {/* Campaign Feed */}
        <View className="mb-lg">
          <View className="flex-row items-start justify-between mb-sm gap-sm">
            <View className="flex-1">
              <Text style={{ fontSize: ss(18) }} className="font-title mb-1 font-semibold">{t('home.campaignsTitle', 'Campaigns & Offers')}</Text>
              <Text style={{ fontSize: ss(12) }} className="font-label text-on-surface-variant opacity-80">
                {t('home.campaignsSubtitle', 'Browse running campaigns and offers from Tmcel.')}
              </Text>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('home.refreshCampaigns', 'Refresh campaigns')} style={{ minHeight: 48, justifyContent: 'center' }} onPress={refetchCampaigns} className="self-start bg-surface-container-high rounded-full px-md active:opacity-80">
              <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-bold">{t('common.refresh', 'Refresh')}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-md">
            {[
              { key: 'all', label: allCategoryLabel },
              { key: 'saved', label: t('common.saved', 'Saved') },
              ...campaignCategories.map((category: string) => ({
                key: category,
                label: translateCampaignCategory(category, t),
              })),
            ].map((filter: { key: string; label: string }) => (
              <TouchableOpacity
                key={`campaign-filter-${filter.key}`}
                accessibilityRole="button"
                accessibilityLabel={filter.label}
                accessibilityState={{ selected: campaignFilter === filter.key }}
                style={{ minHeight: 48, justifyContent: 'center' }}
                className={`px-4 py-2 rounded-full bg-surface-container-high mr-2 opacity-60 ${
                  campaignFilter === filter.key ? 'bg-primary-container opacity-100' : ''
                }`}
                onPress={() => setCampaignFilter(filter.key)}
              >
                <Text style={{ fontSize: ss(12) }} className={`font-label ${campaignFilter === filter.key ? 'text-primary font-semibold' : 'text-on-surface-variant'}`}>
                  {filter.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {campaignFeedState === 'stale' ? (
            <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)) }} className="mb-sm font-body text-on-surface-variant">
              {t('marketplace.staleReadOnly', 'Connection unavailable. Showing previously loaded items that may be out of date. Activation is disabled until refresh succeeds.')}
            </Text>
          ) : null}

          {campaignFeedState === 'error' ? (
            <View className="bg-surface-container-lowest rounded-xl p-md mb-md shadow-sm items-center justify-center">
              <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface text-center">
                {t('home.campaignLoadError', 'Campaigns could not be loaded. Check your connection and try again.')}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('home.refreshCampaigns', 'Retry campaign feed')}
                onPress={() => void refetchCampaigns()}
                style={{ minHeight: 48, justifyContent: 'center' }}
                className="mt-sm rounded-full bg-surface-container-high px-md py-sm"
              >
                <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-bold">
                  {t('common.retry', 'Retry')}
                </Text>
              </TouchableOpacity>
            </View>
          ) : campaignFeedState === 'loading' ? (
            <View className="bg-surface-container-lowest rounded-xl p-md mb-md shadow-sm items-center justify-center">
              <ActivityIndicator size="small" color="#111316" />
            </View>
          ) : campaignFeedState === 'empty' ? (
            <View className="bg-surface-container-lowest rounded-xl p-md mb-md shadow-sm items-center justify-center">
              <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface">
                {campaignFilter === 'saved'
                  ? t('home.campaignSavedEmpty', 'You have not saved any campaigns yet.')
                  : t('home.campaignEmpty', 'No campaigns available right now.')}
              </Text>
            </View>
          ) : (
            visibleCampaigns.map((campaign: CampaignItem, index: number) => {
              const isSaved = campaignFavorites[campaign.id] ?? campaign.saved;
              return (
                <MotiView
                  key={campaign.id}
                  from={{ opacity: 0, translateY: 15 }}
                  animate={{ opacity: 1, translateY: 0 }}
                  transition={{ type: 'spring', damping: 15, delay: index * 60 }}
                  className="bg-surface-container-lowest rounded-xl mb-md shadow-sm overflow-hidden"
                >
                  <View className="p-md">
                    <View className="flex-row justify-between items-start mb-sm">
                      <View className="flex-row items-center gap-2 flex-1 pr-sm">
                        {campaign.category ? (
                          <View className="bg-primary-container rounded-full px-2.5 py-1">
                            <Text style={{ fontSize: ss(9) }} className="font-caption text-on-primary-fixed font-black uppercase">
                              {translateCampaignCategory(campaign.category, t)}
                            </Text>
                          </View>
                        ) : null}
                        <Text style={{ fontSize: ss(10) }} className="font-caption text-on-surface-variant uppercase font-bold">
                          {campaign.customer_action_enabled ? t('home.campaignOffer', 'Offer') : t('home.campaignInfo', 'Info')}
                        </Text>
                      </View>
                      <TouchableOpacity
                        accessibilityRole="button"
                accessibilityLabel={isSaved ? t('home.removeSavedCampaign', 'Remove saved campaign') : t('home.saveCampaign', 'Save campaign')}
                        accessibilityState={{ selected: isSaved }}
                        style={{ width: 48, height: 48 }}
                        className="rounded-full items-center justify-center bg-surface-container-high active:scale-95"
                        onPress={() => toggleCampaignFavorite(campaign)}
                      >
                        <Star
                          size={rs(15)}
                          color={isSaved ? '#2260a2' : 'rgba(26, 28, 28, 0.6)'}
                          fill={isSaved ? '#2260a2' : 'transparent'}
                        />
                      </TouchableOpacity>
                    </View>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${t('campaign.viewDetails', 'View Details')}: ${campaign.title}`}
                      style={{ minHeight: 48 }}
                      activeOpacity={0.85}
                      onPress={() => openCampaignDetails(campaign)}
                    >
                      <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface">{campaign.title}</Text>
                      {campaign.summary ? (
                        <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant mt-1 leading-[20px]">
                          {campaign.summary}
                        </Text>
                      ) : null}
                      {campaign.customer_copy_is_fallback ? (
                        <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)) }} className="mt-sm font-body text-on-surface-variant">
                          {t('campaign.translationUnavailable', 'This item is shown in a fallback language. Activation is disabled until Tmcel provides complete copy in your selected language.')}
                        </Text>
                      ) : null}
                      <Text style={{ fontSize: ss(12) }} className="font-label text-on-surface-variant opacity-70 mt-2">
                        {campaign.customer_eligible === true
                          ? t('campaign.eligibleForYou', 'Available to you.')
                          : campaign.customer_eligible === false
                            ? t('campaign.notAvailable', 'Not currently available.')
                            : t('campaign.eligibilityMayApply', 'Eligibility may apply.')}
                      </Text>
                      {campaign.benefit ? (
                        <Text style={{ fontSize: ss(12) }} className="font-label mt-2 text-primary font-semibold">
                          {campaign.benefit}
                        </Text>
                      ) : null}
                      {campaign.expiry ? (
                        <Text style={{ fontSize: ss(11) }} className="font-label mt-1 text-on-surface-variant">
                          {t('home.campaignExpiry', 'Expires {date}').replace('{date}', formatCampaignExpiry(campaign.expiry, language))}
                        </Text>
                      ) : null}
                      <View className="mt-md flex-row justify-between items-center gap-sm">
                        <Text style={{ fontSize: ss(12) }} className="font-label text-on-surface-variant font-bold">
                          {campaign.customer_eligible === true
                            ? t('home.campaignEligible', 'Eligible')
                            : campaign.customer_eligible === false
                              ? t('home.campaignNotEligible', 'Not eligible')
                              : t('home.campaignEligibilityVaries', 'Eligibility varies')}
                        </Text>
                        <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-black uppercase">
                          {campaign.customer_action_enabled ? (campaign.cta_label || t('campaign.continueViaTmcel', 'Continue via Tmcel')) : t('campaign.viewDetails', 'View Details')}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                </MotiView>
              );
            })
          )}
        </View>

        {/* Only render the Home marketplace shelf when CVM returned safe offers. */}
        {shouldShowMarketplacePicks(safeOffers) && (
        <View className="mb-lg">
           <Text style={{ fontSize: ss(18) }} className="font-title mb-md font-semibold">
             {t('home.marketplacePicks', 'Marketplace Picks')}
           </Text>
           {offersAreStale ? (
             <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)) }} className="mb-sm font-body text-on-surface-variant">
               {t('marketplace.staleReadOnly', 'Connection unavailable. Showing previously loaded items that may be out of date. Activation is disabled until refresh succeeds.')}
             </Text>
           ) : null}
           <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-md">
              {offerCategoryOptions.map((cat: { key: string; label: string }) => (
                <TouchableOpacity
                  key={cat.key}
                  accessibilityRole="button"
                  accessibilityLabel={cat.label}
                  accessibilityState={{ selected: activeCategory === cat.key }}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  className={`px-4 py-2 rounded-full bg-surface-container-high mr-2 opacity-60 ${
                    activeCategory === cat.key ? 'bg-primary-container opacity-100' : ''
                  }`}
                  onPress={() => setActiveCategory(cat.key)}
                >
                  <Text style={{ fontSize: ss(12) }} className={`font-label ${activeCategory === cat.key ? 'text-primary font-bold' : ''}`}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
           </ScrollView>
            <View className="gap-md">
              {filteredOffers.slice(0, 3).map((offer: any, idx: number) => (
                <MotiView
                  key={offer.id}
                  from={{ opacity: 0, translateY: 10 }}
                  animate={{ opacity: 1, translateY: 0 }}
                  transition={{ type: 'spring', damping: 15, delay: idx * 50 }}
                  className="flex-row items-center bg-surface-container-lowest p-3 rounded-xl shadow-sm border border-outline-variant"
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`${offer.display_only ? `${t('marketplace.informationOnly', 'Information only')}. ` : ''}${t('campaign.viewDetails', 'View Details')}: ${offer.title}`}
                    style={{ minHeight: 48 }}
                    className="flex-row items-center flex-1"
                    onPress={() => openOfferDetails(offer, 'home_marketplace_picks')}
                  >
                     <View style={{ width: rs(44), height: rs(44) }} className="rounded-xl bg-surface-container-high justify-center items-center" />
                     <View className="flex-1 ml-3">
                        <Text style={{ fontSize: ss(14) }} className="font-title font-bold text-on-surface" numberOfLines={1}>
                          {offer.title}
                        </Text>
                        {offer.display_only ? (
                          <Text accessibilityLabel={t('marketplace.informationOnly', 'Information only')} style={{ fontSize: ss(11) }} className="font-label font-bold text-primary mt-1">
                            {t('marketplace.informationOnly', 'Information only')}
                          </Text>
                        ) : null}
                        <Text style={{ fontSize: ss(12) }} className="font-label text-primary mt-1 font-semibold">
                          {formatOfferPrice(offer.price, offer.currency, language)}
                        </Text>
                     </View>
                     <ChevronRight size={rs(18)} color="rgba(26, 28, 28, 0.4)" />
                  </TouchableOpacity>
                </MotiView>
              ))}
           </View>
        </View>
        )}
        {marketplaceError && (
          <View className="mb-lg items-center rounded-xl bg-surface-container-lowest p-md">
            <Text style={{ fontSize: ss(13) }} className="font-body text-on-surface text-center">
              {t('home.offersLoadError', 'Offers could not be loaded. Check your connection and try again.')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('common.retry', 'Retry')}
              onPress={() => void refetchMarketplace()}
              className="mt-sm rounded-full bg-surface-container-high px-md py-sm"
            >
              <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-bold">
                {t('common.retry', 'Retry')}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Search Modal */}
      <Modal visible={searchVisible} transparent animationType="slide" onRequestClose={() => setSearchVisible(false)}>
        <View className="flex-1 justify-end bg-black/35">
          <View className="bg-surface rounded-t-xl p-md max-h-[70%]">
            <View className="flex-row justify-between items-center mb-md">
              <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface">
                {t('home.searchOffers', 'Search Offers')}
              </Text>
              <TouchableOpacity onPress={() => setSearchVisible(false)}>
                <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-bold">{t('common.close', 'Close')}</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-md">
              {offerCategoryOptions.map((cat: { key: string; label: string }) => (
                <TouchableOpacity
                  key={`search-${cat.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={cat.label}
                  accessibilityState={{ selected: activeCategory === cat.key }}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  className={`px-4 py-2 rounded-full bg-surface-container-high mr-2 opacity-60 ${
                    activeCategory === cat.key ? 'bg-primary-container opacity-100' : ''
                  }`}
                  onPress={() => setActiveCategory(cat.key)}
                >
                  <Text style={{ fontSize: ss(12) }} className={`font-label ${activeCategory === cat.key ? 'text-primary font-bold' : ''}`}>{cat.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput
              accessibilityLabel={t('home.searchOffers', 'Search Offers')}
              value={offerSearchQuery}
              onChangeText={setOfferSearchQuery}
              placeholder={t('home.searchOffersPlaceholder', 'Search by offer, benefit or bundle')}
              placeholderTextColor="#777b80"
              returnKeyType="search"
              style={{ minHeight: 48, borderRadius: 14, paddingHorizontal: 14, marginBottom: 12, backgroundColor: '#f3f4f6', color: '#111316' }}
            />
            {searchableOffers.length === 0 ? (
              <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant p-4 text-center">
                {t('home.noOffersCategory', 'No offers match this category yet.')}
              </Text>
            ) : (
              <ScrollView className="space-y-sm">
                {searchableOffers.slice(0, 6).map((offer: any) => (
                  <TouchableOpacity
                    key={`filtered-${offer.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${offer.display_only ? `${t('marketplace.informationOnly', 'Information only')}. ` : ''}${t('campaign.viewDetails', 'View Details')}: ${offer.title}`}
                    onPress={() => openOfferDetails(offer, 'home_offer_search')}
                    className="bg-surface-container-lowest rounded-md p-md mb-sm shadow-sm"
                  >
                    <Text style={{ fontSize: ss(14) }} className="font-title font-bold text-on-surface">{offer.title}</Text>
                    {offer.display_only ? (
                      <Text accessibilityLabel={t('marketplace.informationOnly', 'Information only')} style={{ fontSize: ss(11) }} className="font-label font-bold text-primary mt-1">
                        {t('marketplace.informationOnly', 'Information only')}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: ss(12) }} className="font-label text-primary mt-1 font-semibold">
                      {formatOfferPrice(offer.price, offer.currency, language)}
                    </Text>
                    {!!offer.benefit && <Text style={{ fontSize: ss(12) }} className="font-body text-on-surface-variant mt-1">{offer.benefit}</Text>}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <CampaignDetailModal
        visible={campaignActionVisible && Boolean(selectedCampaignForDetails)}
        onClose={() => setCampaignActionVisible(false)}
        campaign={selectedCampaignForDetails}
        onCustomerAction={handleCampaignCustomerAction}
      />

      {/* Notifications Modal */}
      <Modal
        visible={notificationsVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setNotificationsVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/35">
          <View className="bg-surface rounded-t-xl p-lg max-h-[75%]">
            <View className="flex-row justify-between items-center mb-md pb-xs border-b border-outline-variant">
              <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface">{t('home.notificationsTitle', 'Notifications')}</Text>
              <View className="flex-row gap-3 items-center">
                <TouchableOpacity
                  onPress={handleMarkAllNotificationsRead}
                  disabled={isMarkingAllRead || unreadVisibleCount === 0}
                >
                  <Text style={{ fontSize: ss(12) }} className={`font-label text-primary font-bold ${unreadVisibleCount === 0 ? 'opacity-40' : ''}`}>
                    {t('home.markAllRead', 'Mark all as read')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setNotificationsVisible(false)}>
                  <Text style={{ fontSize: ss(12) }} className="font-label text-primary font-bold">{t('common.close', 'Close')}</Text>
                </TouchableOpacity>
              </View>
            </View>
            {isNotifLoading || isFetchingNotifications ? (
              <View className="py-lg items-center">
                <ActivityIndicator size="small" color="#111316" />
                <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface mt-2">
                  {t('home.notificationsLoading', 'Loading notifications...')}
                </Text>
              </View>
            ) : notificationError ? (
              <View className="py-lg items-center">
                <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface">{notificationError}</Text>
                <TouchableOpacity className="mt-md bg-primary-container px-md py-sm rounded-full" onPress={handleRefreshNotifications}>
                  <Text style={{ fontSize: ss(12) }} className="font-label text-on-primary-fixed font-bold">{t('home.retry', 'Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : filteredNotifications.length === 0 ? (
              <View className="py-lg items-center">
                <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant">
                  {t('home.notificationsEmpty', 'No notifications available right now.')}
                </Text>
              </View>
            ) : (
              <ScrollView
                refreshControl={
                  <RefreshControl
                    refreshing={isNotifRefreshing}
                    onRefresh={handleRefreshNotifications}
                    tintColor="#111316"
                  />
                }
              >
                {filteredNotifications.map((item: any) => (
                  <TouchableOpacity
                    key={item.id}
                    className="bg-surface-container-lowest rounded-md p-md mb-sm shadow-sm border border-outline-variant relative"
                    onPress={() => handleNotificationPress(item)}
                    activeOpacity={0.8}
                  >
                    <View className="flex-row justify-between items-center mb-1">
                      <Text style={{ fontSize: ss(14) }} className="font-title font-bold text-on-surface pr-md flex-1" numberOfLines={1}>{item.title}</Text>
                      {!item.is_read ? <View className="w-2.5 h-2.5 rounded-full bg-error" /> : null}
                    </View>
                    <Text style={{ fontSize: ss(12) }} className="font-body text-on-surface-variant mt-1">{item.body}</Text>
                  </TouchableOpacity>
                ))}
                {notificationResponse?.data?.next_cursor ? (
                  <TouchableOpacity className="mt-md bg-primary-container px-md py-sm rounded-full items-center justify-center" onPress={handleLoadMoreNotifications}>
                    <Text style={{ fontSize: ss(12) }} className="font-label text-on-primary-fixed font-bold">{t('home.loadMore', 'Load more')}</Text>
                  </TouchableOpacity>
                ) : null}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const ActionIcon = ({ sizeClass, Icon, label, color, iconColor, onPress }: any) => {
  const { ss, rs } = useResponsiveScale();
  const isCompact = sizeClass === 'compact';
  const size = isCompact ? rs(54) : rs(64);
  const iconSize = isCompact ? rs(20) : rs(24);
  return (
    <TouchableOpacity className="items-center flex-1 active:scale-95" onPress={onPress}>
       <View style={{ backgroundColor: color, width: size, height: size }} className="rounded-[20px] justify-center items-center mb-2 shadow-sm">
          <Icon color={iconColor} size={iconSize} />
       </View>
       <Text style={{ fontSize: ss(12) }} className="font-label font-bold text-on-surface-variant">{label}</Text>
    </TouchableOpacity>
  );
};

export default HomeScreen;
