import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View, Text, SafeAreaView, ScrollView, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { MotiView } from 'moti';
import { Tag } from 'lucide-react-native';
import { useGetCampaignsDataQuery, useGetCvmMarketplaceQuery, useGetStorePackageCatalogQuery } from '../services/apiSlice';
import { track } from '../services/analytics';
import { useI18n } from '../services/i18n';
import { buildMarketplaceOfferAccessibilityLabel, formatOfferPrice, formatServiceCurrency } from '../services/formatters';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useWindowSizeClass } from '../hooks/useWindowSizeClass';
import { getResponsiveLayout, getResponsiveSpacing } from '../theme/responsive';

// New Components
import CampaignCard from '../components/CampaignCard';
import CampaignDetailModal from '../components/CampaignDetailModal';
import {
  CampaignItem,
  applyCustomerLocalization,
  getMarketplaceFeedStates,
  getCampaignFeedState,
  getNormalizedCampaignItems,
  resolveCustomerMarketplaceOffers,
  filterCustomerItemsByCategory,
  shouldShowMarketplaceCategoryEmpty,
  translateCampaignCategory,
  normalizeOfferAsCampaignItem,
  unwrapMarketplacePayload,
  makeCustomerItemsReadOnly,
  shouldTreatCustomerFeedAsStale,
  loadCampaignFavorites,
  saveCampaignFavorites,
  resolveCurrentCustomerActionItem,
} from '../services/campaigns';
import { useCampaignUssdAction } from '../hooks/useCampaignUssdAction';

/**
 * MarketplaceScreen Component
 * 
 * Customer marketplace for viewing safe CVM-driven campaigns and offers.
 */
const MarketplaceScreen = () => {
  const { language, t } = useI18n();
  const isFocused = useIsFocused();
  const { data: marketplaceData, isLoading: offersAreLoading, isFetching: offersAreFetching, error: offersHaveError, refetch } = useGetCvmMarketplaceQuery();
  const { data: campaignFeed, isLoading: campaignsAreLoading, isFetching: campaignsAreFetching, error: campaignsHaveError, refetch: refetchCampaigns } = useGetCampaignsDataQuery();
  const { data: packageCatalog, isLoading: packagesAreLoading, isFetching: packagesAreFetching, error: packagesHaveError, refetch: refetchPackages } = useGetStorePackageCatalogQuery();
  const allCategoryLabel = t('common.all', 'All');
  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedCampaign, setSelectedCampaign] = useState<any | null>(null);
  const [campaignFavorites, setCampaignFavorites] = useState<Record<string, boolean>>({});
  const marketplaceScrollRef = useRef<ScrollView>(null);
  const [packageSectionY, setPackageSectionY] = useState(0);
  const handleCampaignCustomerAction = useCampaignUssdAction('marketplace');

  const { ss, rs, width } = useResponsiveScale();
  const { sizeClass } = useWindowSizeClass();
  const layout = getResponsiveLayout(sizeClass);
  const spacing = getResponsiveSpacing(sizeClass);

  // Customer terms and instructions stay readable on narrow devices while respecting OS text scaling.
  const readableDetailTextSize = (baseSize: number) => Math.max(14, ss(baseSize));

  const campaignPayload = unwrapMarketplacePayload(campaignFeed);
  const packageCatalogPayload = unwrapMarketplacePayload(packageCatalog);
  const safeOffers = resolveCustomerMarketplaceOffers(marketplaceData)
    .map((item) => applyCustomerLocalization(item, language));
  const safeCampaigns: CampaignItem[] = getNormalizedCampaignItems(campaignPayload)
    .map((item) => applyCustomerLocalization(item, language));
  // The API slice returns the sanitized catalogue; do not normalize twice and drop stable package refs.
  const safePackages = (Array.isArray(packageCatalogPayload?.packages) ? packageCatalogPayload.packages : [])
    .map((item: any) => applyCustomerLocalization(item, language));
  const safeServices = Array.isArray(packageCatalogPayload?.services) ? packageCatalogPayload.services : [];
  const staleCampaigns = shouldTreatCustomerFeedAsStale(
    Boolean(campaignFeed), campaignsAreFetching || campaignsAreLoading, Boolean(campaignsHaveError),
  );
  const staleOffers = shouldTreatCustomerFeedAsStale(
    Boolean(marketplaceData), offersAreFetching || offersAreLoading, Boolean(offersHaveError),
  );
  const stalePackages = shouldTreatCustomerFeedAsStale(
    Boolean(packageCatalog), packagesAreFetching || packagesAreLoading, Boolean(packagesHaveError),
  );
  const hasStaleFeed = staleCampaigns || staleOffers || stalePackages;
  const displayCampaigns = staleCampaigns ? makeCustomerItemsReadOnly(safeCampaigns) : safeCampaigns;
  const displayOffers = staleOffers ? makeCustomerItemsReadOnly(safeOffers) : safeOffers;
  const displayPackages = stalePackages ? makeCustomerItemsReadOnly(safePackages) : safePackages;
  const selectedItemIsPackage = selectedCampaign?.item_kind === 'offer' &&
    safePackages.some((item: any) => String(item.id) === selectedCampaign.id);
  const selectedCampaignForDetails = resolveCurrentCustomerActionItem(
    selectedCampaign,
    selectedCampaign?.item_kind === 'offer'
      ? (selectedItemIsPackage ? displayPackages : displayOffers).map((item: any) => normalizeOfferAsCampaignItem(item))
      : displayCampaigns,
    selectedCampaign?.item_kind === 'offer'
      ? (selectedItemIsPackage ? stalePackages : staleOffers)
      : staleCampaigns,
  );
  const packageFeedState = getCampaignFeedState({
    isFetching: packagesAreFetching || packagesAreLoading,
    isError: Boolean(packagesHaveError),
    hasCachedData: Boolean(packageCatalog),
    itemCount: displayPackages.length,
  });
  const feedStates = getMarketplaceFeedStates({
    campaignIsFetching: campaignsAreFetching || campaignsAreLoading,
    campaignIsError: Boolean(campaignsHaveError),
    campaignHasCachedData: Boolean(campaignFeed),
    campaignCount: displayCampaigns.length,
    offersAreFetching: offersAreFetching || offersAreLoading,
    offersHaveError: Boolean(offersHaveError),
    offersHaveCachedData: Boolean(marketplaceData),
    offerCount: displayOffers.length,
  });
  const visibleCategories = Array.from(new Set([
    ...safeOffers.map((offer) => offer.category),
    ...safeCampaigns.map((campaign) => campaign.category),
    ...safePackages.map((product) => product.category),
    ...safeServices.map((service: any) => service.category),
  ].filter(Boolean)));
  const categoryOptions = [
    { key: 'all', label: allCategoryLabel },
    ...visibleCategories.map((category: string) => ({
      key: category.toLowerCase(),
      label: translateCampaignCategory(category, t),
    })),
  ];

  const refreshFeeds = useCallback(() => {
    void refetch();
    void refetchCampaigns();
    void refetchPackages();
  }, [refetch, refetchCampaigns, refetchPackages]);

  // Revalidate customer actions whenever the tab is revisited, not only after a manual retry.
  useFocusEffect(useCallback(() => {
    refreshFeeds();
  }, [refreshFeeds]));

  // A tab can remain mounted while Android backgrounds the app; refresh on resume when visible.
  const appState = useRef(AppState.currentState);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const resumed = appState.current !== 'active' && nextState === 'active';
      appState.current = nextState;
      if (resumed && isFocused) refreshFeeds();
    });
    return () => subscription.remove();
  }, [isFocused, refreshFeeds]);

  useEffect(() => {
    track('screen_view', { name: 'marketplace' }, { screen: 'marketplace' });
  }, []);

  // Restore customer bookmark choices from the same local store used on Home.
  useEffect(() => {
    loadCampaignFavorites().then(setCampaignFavorites);
  }, []);

  const toggleCampaignFavorite = async (campaign: CampaignItem) => {
    const isSaved = campaignFavorites[campaign.id] ?? campaign.saved;
    const nextValue = !isSaved;
    const nextFavorites = { ...campaignFavorites, [campaign.id]: nextValue };
    setCampaignFavorites(nextFavorites);
    await saveCampaignFavorites(nextFavorites);
    track(
      nextValue ? 'campaign_save' : 'campaign_unsave',
      { campaign_id: campaign.id, category: campaign.category },
      { screen: 'marketplace', placement: 'campaign_feed' },
    );
  };

  const handleViewOffer = (product: any) => {
    track(
      'offer_click',
      { item_id: product?.id, placement: 'marketplace_grid' },
      { screen: 'marketplace', placement: 'marketplace_grid' },
    );
    track(
      'campaign_details_open',
      { offer_id: product?.id, category: product?.category },
      { screen: 'marketplace', placement: 'offer_feed' },
    );
    setSelectedCampaign(normalizeOfferAsCampaignItem(product));
  };

  const cardWidth = width <= 640
    ? width - spacing.md * 2
    : (width - spacing.md * 2 - spacing.md) / 2;

  // Filter content based on active category
  const filteredOffers = filterCustomerItemsByCategory(displayOffers, activeCategory);
  const filteredCampaigns = filterCustomerItemsByCategory(displayCampaigns, activeCategory);
  const filteredPackages = filterCustomerItemsByCategory(displayPackages, activeCategory);
  const filteredServices = filterCustomerItemsByCategory(safeServices, activeCategory);
  const servicesFeedState = getCampaignFeedState({
    isFetching: packagesAreFetching || packagesAreLoading,
    isError: Boolean(packagesHaveError),
    hasCachedData: Boolean(packageCatalog),
    itemCount: safeServices.length,
  });

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView ref={marketplaceScrollRef} contentContainerStyle={{ padding: spacing.md, paddingBottom: layout.tabBarHeight + spacing.xl }}>
        <View className="mb-sm">
          <Image source={require('../../TmcelLogo.png')} style={{ width: layout.logoWidth, height: layout.logoHeight, alignSelf: 'flex-start' }} resizeMode="contain" />
        </View>
        <Text accessibilityRole="header" style={{ fontSize: ss(24) }} className="font-headline font-bold text-on-surface">{t('marketplace.title', 'Marketplace')}</Text>
        <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant mb-lg">
          {t('marketplace.subtitle', 'Explore Tmcel campaigns, account offers and public packages.')}
        </Text>

        {hasStaleFeed && (
          <View accessibilityRole="alert" className="mb-lg rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
            <Text style={{ fontSize: ss(14) }} className="font-label font-bold text-on-surface">
              {t('marketplace.staleReadOnly', 'Connection unavailable. Showing previously loaded items that may be out of date. Activation is disabled until refresh succeeds.')}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.retry', 'Retry')} style={{ minHeight: 48, justifyContent: 'center' }} onPress={refreshFeeds} className="mt-xs self-start rounded-full bg-primary px-lg">
              <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Categories come only from the live, customer-safe CVM feed. */}
        {visibleCategories.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-lg" contentContainerStyle={{ gap: spacing.sm }}>
            {categoryOptions.map((category: { key: string; label: string }) => {
              const isSelected = activeCategory === category.key;
              return (
                <TouchableOpacity
                  key={category.key}
                  accessibilityRole="button"
                  accessibilityLabel={category.label}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setActiveCategory(category.key)}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: spacing.md,
                    backgroundColor: isSelected ? '#111316' : '#f3f4f6',
                    borderRadius: rs(17),
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{ fontSize: ss(12), fontWeight: '700' }}
                    className={isSelected ? 'text-white' : 'text-on-surface-variant'}
                  >
                    {category.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t('marketplace.browsePackages', 'Browse Tmcel packages')}
          style={{ minHeight: 48, justifyContent: 'center' }}
          onPress={() => {
            setActiveCategory('all');
            requestAnimationFrame(() => marketplaceScrollRef.current?.scrollTo({ y: Math.max(0, packageSectionY - spacing.md), animated: true }));
          }}
          className="mb-lg rounded-full bg-primary px-lg self-start"
        >
          <Text className="font-label font-bold text-white">{t('marketplace.browsePackages', 'Browse Tmcel packages')}</Text>
        </TouchableOpacity>

        {/* Campaigns Feed Section (from CVM) */}
        {(feedStates.campaigns === 'error' || feedStates.campaigns === 'loading' || filteredCampaigns.length > 0) && (
          <View className="mb-lg">
            <Text accessibilityRole="header" style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.campaigns', 'Campaigns & Deals')}
            </Text>
            {feedStates.campaigns === 'error' ? (
              <View accessibilityRole="alert" className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
                <Text className="font-body text-[14px] text-on-surface text-center">
                  {t('marketplace.campaignsLoadError', 'Campaigns could not be loaded. Check your connection and try again.')}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t('marketplace.retryCampaigns', 'Retry campaigns')}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  onPress={() => void refetchCampaigns()}
                  className="mt-sm rounded-full bg-primary px-lg"
                >
                  <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : feedStates.campaigns === 'loading' ? (
              <View accessibilityRole="progressbar" accessibilityLabel={t('marketplace.campaignsLoading', 'Loading campaigns...')} className="items-center rounded-xl bg-surface-container-lowest p-lg">
                <ActivityIndicator size="small" color="#111316" />
                <Text className="mt-sm font-body text-on-surface-variant">{t('marketplace.campaignsLoading', 'Loading campaigns...')}</Text>
              </View>
            ) : filteredCampaigns.length > 0 ? filteredCampaigns.map((campaign) => (
              <CampaignCard
                key={campaign.id}
                campaign={{ ...campaign, saved: campaignFavorites[campaign.id] ?? campaign.saved }}
                onToggleSave={() => { void toggleCampaignFavorite(campaign); }}
                onPressAction={() => {
                  track(
                    'campaign_details_open',
                    { campaign_id: campaign.id, category: campaign.category },
                    { screen: 'marketplace', placement: 'campaign_feed' },
                  );
                  setSelectedCampaign(campaign);
                }}
              />
            )) : null}
          </View>
        )}

        {/* Featured/Shop Offers Section */}
        {(feedStates.offers === 'error' || feedStates.offers === 'loading' || filteredOffers.length > 0) && (
          <View>
            <Text accessibilityRole="header" style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.featuredOffers', 'Featured Offers')}
            </Text>
            {feedStates.offers === 'error' ? (
              <View accessibilityRole="alert" className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
                <Text className="font-body text-[14px] text-on-surface text-center">
                  {t('marketplace.offersLoadError', 'Offers could not be loaded. Please try again.')}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t('marketplace.retryOffers', 'Retry offers')}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  onPress={() => void refetch()}
                  className="mt-sm rounded-full bg-primary px-lg"
                >
                  <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : feedStates.offers === 'loading' ? (
              <View accessibilityRole="progressbar" accessibilityLabel={t('marketplace.offersLoading', 'Loading offers...')} className="items-center rounded-xl bg-surface-container-lowest p-lg">
                <ActivityIndicator size="small" color="#111316" />
                <Text className="mt-sm font-body text-on-surface-variant">{t('marketplace.offersLoading', 'Loading offers...')}</Text>
              </View>
            ) : <View className="flex-row flex-wrap" style={{ gap: spacing.md }}>
              {filteredOffers.map((product: any, index: number) => (
                <MotiView
                  key={product.id}
                  from={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: 'spring', damping: 15, delay: index * 40 }}
                  style={{ width: cardWidth }}
                  className="bg-surface-container-lowest p-md rounded-xl shadow-sm border border-outline-variant justify-between"
                >
                  {product.promo_badge && (
                    <View className="absolute top-2 left-2 bg-[#F0FDF4] px-2 py-0.5 rounded border border-[#22C55E]/10 z-10">
                      <Text style={{ fontSize: ss(11) }} className="text-[#15803D] font-bold uppercase">{product.promo_badge}</Text>
                    </View>
                  )}

                  <View className="items-center justify-center my-md">
                    <View style={{ width: rs(40), height: rs(40) }} className="rounded-full bg-primary-container justify-center items-center">
                      <Tag size={rs(18)} color="#111316" />
                    </View>
                  </View>

                  <View>
                    <Text style={{ fontSize: ss(13) }} className="font-title font-black text-on-surface mb-1">
                      {product.title}
                    </Text>
                    {product.display_only ? (
                      <Text accessibilityLabel={t('marketplace.informationOnly', 'Information only')} style={{ fontSize: readableDetailTextSize(12) }} className="mb-sm font-label font-bold text-primary">
                        {t('marketplace.informationOnly', 'Information only')}
                      </Text>
                    ) : null}
                    {product.discount_pct && (
                      <Text style={{ fontSize: ss(11) }} className="text-secondary font-bold mb-2">
                        {product.discount_pct}% {t('marketplace.discountSuffix', 'OFF')}
                      </Text>
                    )}
                    <Text style={{ fontSize: ss(14) }} className="font-display font-black text-on-surface mb-md">
                      {formatOfferPrice(product.price, product.currency, language)}
                    </Text>
                    {product.benefit ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="font-body text-on-surface-variant mb-sm">
                        {product.benefit}
                      </Text>
                    ) : null}
                    {product.customer_copy_is_fallback ? (
                      <Text accessibilityRole="alert" style={{ fontSize: readableDetailTextSize(14) }} className="mb-sm font-body text-on-surface-variant">
                        {t('campaign.translationUnavailable', 'This item is shown in a fallback language. Activation is disabled until Tmcel provides complete copy in your selected language.')}
                      </Text>
                    ) : null}
                    {product.validity ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="font-body text-on-surface-variant mb-sm">
                        {t('campaign.validity', 'Validity')}: {product.validity}
                      </Text>
                    ) : null}
                    {product.customer_eligible === true ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="font-body text-on-surface-variant mb-sm">
                        {t('campaign.eligibleForYou', 'Available to you.')}
                      </Text>
                    ) : product.customer_eligible === false ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="font-body text-on-surface-variant mb-sm">
                        {t('campaign.notAvailable', 'Not currently available.')}
                      </Text>
                    ) : product.display_only ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="font-body text-on-surface-variant mb-sm">
                        {t('campaign.eligibilityMayApply', 'Eligibility may apply.')}
                      </Text>
                    ) : null}

                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={buildMarketplaceOfferAccessibilityLabel({
                        actionLabel: product.display_only
                          ? `${t('marketplace.informationOnly', 'Information only')}. ${t('campaign.viewDetails', 'View Details')}`
                          : t('campaign.viewDetails', 'View Details'),
                        title: product.title,
                        promoBadge: product.promo_badge,
                        discountPercent: product.discount_pct,
                        discountSuffix: t('marketplace.discountSuffix', 'OFF'),
                        benefit: product.benefit,
                        price: product.price,
                        currency: product.currency,
                        validity: product.validity,
                        availabilityWindow: product.time_window
                          ? `${t('marketplace.timeWindow', 'Tmcel time window (purpose and timezone not specified)')}: ${product.time_window}`
                          : undefined,
                        language,
                      })}
                      style={{ minHeight: 48 }}
                      onPress={() => handleViewOffer(product)}
                      className="bg-primary rounded-lg justify-center items-center active:bg-primary-container"
                    >
                      <Text style={{ fontSize: ss(12) }} className="font-black text-white">
                          {t('campaign.viewDetails', 'View Details')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </MotiView>
              ))}
            </View>}
          </View>
        )}

        {/* The public catalogue is a separate CVM feed from targeted campaigns and offers. */}
        {(packageFeedState === 'error' || packageFeedState === 'loading' || packageFeedState === 'empty' || filteredPackages.length > 0) && (
          <View onLayout={(event) => setPackageSectionY(event.nativeEvent.layout.y)} className="mb-lg">
            <Text accessibilityRole="header" style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.storePackages', 'Packages')}
            </Text>
            {packageFeedState === 'error' ? (
              <View accessibilityRole="alert" className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
                <Text className="font-body text-[14px] text-on-surface text-center">
                  {t('marketplace.catalogLoadError', 'Packages and service information could not be loaded. Please try again.')}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t('marketplace.retryPackages', 'Retry packages')}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                  onPress={() => void refetchPackages()}
                  className="mt-sm rounded-full bg-primary px-lg"
                >
                  <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : packageFeedState === 'loading' ? (
              <View accessibilityRole="progressbar" accessibilityLabel={t('marketplace.packagesLoading', 'Loading packages...')} className="items-center rounded-xl bg-surface-container-lowest p-lg">
                <ActivityIndicator size="small" color="#111316" />
                <Text className="mt-sm font-body text-on-surface-variant">
                  {t('marketplace.packagesLoading', 'Loading packages...')}
                </Text>
              </View>
            ) : packageFeedState === 'empty' ? (
              <View className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-lg">
                <Text className="font-body text-[14px] text-on-surface-variant text-center">
                  {t('marketplace.packagesEmpty', 'No public Tmcel packages are available right now.')}
                </Text>
              </View>
            ) : filteredPackages.map((product: any) => (
              <TouchableOpacity
                key={product.id}
                accessibilityRole="button"
                accessibilityLabel={buildMarketplaceOfferAccessibilityLabel({
                  actionLabel: t('campaign.viewDetails', 'View Details'),
                  title: product.title,
                  benefit: product.benefit,
                  price: product.price,
                  currency: product.currency,
                  validity: product.validity,
                  availabilityWindow: product.time_window
                    ? `${t('marketplace.timeWindow', 'Tmcel time window (purpose and timezone not specified)')}: ${product.time_window}`
                    : undefined,
                  language,
                })}
                onPress={() => setSelectedCampaign(normalizeOfferAsCampaignItem(product))}
                className="mb-sm rounded-2xl border border-outline-variant bg-surface-container-lowest p-md"
              >
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-md">
                    <Text style={{ fontSize: ss(15) }} className="font-title font-bold text-on-surface">
                      {product.title}
                    </Text>
                    {product.display_only ? (
                      <Text style={{ fontSize: readableDetailTextSize(12) }} className="mt-xs font-label font-bold text-primary">
                        {t('marketplace.informationOnly', 'Information only')}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-body text-on-surface-variant">
                      {product.benefit}
                    </Text>
                    <Text style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-body text-on-surface-variant">
                      {product.validity}
                    </Text>
                    {product.display_only && product.customer_eligible === null ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-body text-on-surface-variant">
                        {t('campaign.eligibilityMayApply', 'Eligibility may apply.')}
                      </Text>
                    ) : null}
                    {product.customer_copy_is_fallback ? (
                      <Text accessibilityRole="alert" style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-body text-on-surface-variant">
                        {t('campaign.translationUnavailable', 'This item is shown in a fallback language. Activation is disabled until Tmcel provides complete copy in your selected language.')}
                      </Text>
                    ) : null}
                    {product.time_window ? (
                      <Text style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-body text-on-surface-variant">
                        {t('marketplace.timeWindow', 'Tmcel time window (purpose and timezone not specified)')}: {product.time_window}
                      </Text>
                    ) : null}
                  </View>
                  <View className="items-end">
                    <Text style={{ fontSize: ss(15) }} className="font-display font-black text-on-surface">
                      {formatOfferPrice(product.price, product.currency, language)}
                    </Text>
                    <Text style={{ fontSize: readableDetailTextSize(14) }} className="mt-xs font-label font-bold text-primary">
                      {product.customer_action_enabled
                        ? (product.cta_label || t('campaign.continueViaTmcel', 'Continue via Tmcel'))
                        : t('campaign.viewDetails', 'View Details')}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {(servicesFeedState === 'error' && packageFeedState !== 'error' || servicesFeedState === 'loading' || servicesFeedState === 'empty' || filteredServices.length > 0) && (
          <View className="mb-lg">
            <Text accessibilityRole="header" style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.informationServices', 'Helpful Tmcel services')}
            </Text>
            {servicesFeedState === 'error' && packageFeedState !== 'error' ? (
              <View accessibilityRole="alert" className="rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
                <Text className="font-body text-[14px] text-on-surface text-center">
                  {t('marketplace.servicesLoadError', 'Service information could not be loaded. Check your connection and try again.')}
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.retry', 'Retry')} style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => void refetchPackages()} className="mt-sm self-center rounded-full bg-primary px-lg">
                  <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : servicesFeedState === 'loading' ? (
              <View accessibilityRole="progressbar" accessibilityLabel={t('marketplace.servicesLoading', 'Loading service information...')} className="items-center rounded-xl bg-surface-container-lowest p-lg">
                <ActivityIndicator size="small" color="#111316" />
                <Text className="mt-sm font-body text-on-surface-variant">{t('marketplace.servicesLoading', 'Loading service information...')}</Text>
              </View>
            ) : servicesFeedState === 'empty' ? (
              <View className="rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
                <Text className="font-body text-[14px] text-on-surface-variant text-center">
                  {t('marketplace.servicesEmpty', 'No additional service information is available right now.')}
                </Text>
              </View>
            ) : filteredServices.map((service: any, index: number) => {
              const localizedServiceCopy = language === 'pt'
                ? service.localizations?.['pt-MZ']
                : service.localizations?.en;
              const serviceCopy = localizedServiceCopy || service;
              const serviceCopyIsFallback = !localizedServiceCopy;
              return (
                <MotiView
                key={service.id || `${service.category}:${service.title}:${index}`}
                from={{ opacity: 0, translateY: 8 }}
                animate={{ opacity: 1, translateY: 0 }}
                transition={{ type: 'timing', duration: 220, delay: index * 35 }}
                accessibilityRole="summary"
                className="mb-sm rounded-2xl border border-outline-variant bg-surface-container-lowest p-md"
              >
                <View className="mb-sm flex-row items-start justify-between">
                  <Text style={{ fontSize: ss(16) }} className="mr-sm flex-1 font-title font-bold text-on-surface">
                    {serviceCopy.title}
                  </Text>
                  <Text style={{ fontSize: readableDetailTextSize(12) }} className="rounded-full bg-primary-container px-sm py-xs font-label font-bold text-on-surface">
                    {t('marketplace.informationOnly', 'Information only')}
                  </Text>
                </View>
                {serviceCopy.category_label ? (
                  <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-label font-bold text-primary">
                    {serviceCopy.category_label}
                  </Text>
                ) : null}
                <Text style={{ fontSize: readableDetailTextSize(14), lineHeight: readableDetailTextSize(20) }} className="mb-md font-body text-on-surface-variant">{serviceCopy.summary}</Text>
                {serviceCopyIsFallback ? (
                  <Text accessibilityRole="alert" style={{ fontSize: readableDetailTextSize(14) }} className="mb-md font-body text-on-surface-variant">
                    {t('marketplace.translationFallbackInfo', 'This service information is shown in a fallback language; Tmcel has not supplied a complete version in your selected language.')}
                  </Text>
                ) : null}
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-label font-bold text-on-surface">{t('marketplace.serviceLimits', 'Transfer limits')}</Text>
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-body text-on-surface-variant">
                  {t('marketplace.perTransfer', 'Per transfer: {min}–{max} {currency}')
                    .replace('{min}', formatServiceCurrency(service.limits.per_transfer_min, service.amount_currency, language))
                    .replace('{max}', formatServiceCurrency(service.limits.per_transfer_max, service.amount_currency, language))
                    .replace('{currency}', '')}
                </Text>
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-body text-on-surface-variant">
                  {t('marketplace.dailyMaximum', 'Daily maximum: {amount} {currency}')
                    .replace('{amount}', formatServiceCurrency(service.limits.daily_max, service.amount_currency, language))
                    .replace('{currency}', '')}
                </Text>
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-md font-body text-on-surface-variant">
                  {t('marketplace.monthlyMaximum', 'Monthly maximum: {amount} {currency}')
                    .replace('{amount}', formatServiceCurrency(service.limits.monthly_max, service.amount_currency, language))
                    .replace('{currency}', '')}
                </Text>
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-label font-bold text-on-surface">{t('marketplace.ussdInstructions', 'USSD instructions')}</Text>
                <Text selectable style={{ fontSize: readableDetailTextSize(14), lineHeight: readableDetailTextSize(20) }} className="mb-sm font-body text-on-surface-variant">{serviceCopy.channel_instructions.ussd}</Text>
                <Text style={{ fontSize: readableDetailTextSize(14) }} className="mb-xs font-label font-bold text-on-surface">{t('marketplace.smsInstructions', 'SMS instructions')}</Text>
                <Text selectable style={{ fontSize: readableDetailTextSize(14), lineHeight: readableDetailTextSize(20) }} className="mb-md font-body text-on-surface-variant">{serviceCopy.channel_instructions.sms}</Text>
                <Text style={{ fontSize: readableDetailTextSize(14), lineHeight: readableDetailTextSize(20) }} className="font-body text-on-surface-variant">
                  <Text className="font-label font-bold text-on-surface">{t('marketplace.debitNote', 'Debit information')}: </Text>
                  {serviceCopy.debit_note}
                </Text>
                </MotiView>
              );
            })}
          </View>
        )}

        {activeCategory === 'all' && feedStates.campaigns === 'empty' && feedStates.offers === 'empty' && packageFeedState === 'empty' && servicesFeedState === 'empty' && (
          <View className="items-center rounded-2xl border border-outline-variant bg-surface-container-lowest px-lg py-xl">
            <Text style={{ fontSize: ss(16) }} className="font-title font-bold text-on-surface text-center">
              {t('marketplace.emptyTitle', 'No active offers right now')}
            </Text>
            <Text style={{ fontSize: ss(13) }} className="font-body text-on-surface-variant mt-sm text-center">
              {t('marketplace.emptyBody', 'New customer offers and running campaigns from Tmcel will appear here.')}
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('common.refresh', 'Refresh feeds')} style={{ minHeight: 48, justifyContent: 'center' }} onPress={refreshFeeds} className="mt-md rounded-full bg-primary px-lg">
              <Text style={{ fontSize: ss(12) }} className="font-label font-bold text-white">
                {t('common.refresh', 'Refresh')}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {shouldShowMarketplaceCategoryEmpty(
          activeCategory,
          [filteredCampaigns.length, filteredOffers.length, filteredPackages.length, filteredServices.length],
          [feedStates.campaigns, feedStates.offers, packageFeedState, servicesFeedState],
        ) && (
          <View className="items-center rounded-2xl border border-outline-variant bg-surface-container-lowest px-lg py-lg">
            <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant text-center">
              {t('marketplace.categoryEmpty', 'No items are available in this category right now.')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('marketplace.viewAllCategories', 'View all categories')}
              style={{ minHeight: 48, justifyContent: 'center' }}
              onPress={() => setActiveCategory('all')}
              className="mt-sm rounded-full bg-primary px-lg"
            >
              <Text style={{ fontSize: ss(12) }} className="font-label font-bold text-white">
                {t('marketplace.viewAllCategories', 'View all categories')}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Campaign Bottom Sheet Detail Modal */}
      <CampaignDetailModal
        visible={selectedCampaignForDetails !== null}
        onClose={() => setSelectedCampaign(null)}
        campaign={selectedCampaignForDetails}
        onCustomerAction={handleCampaignCustomerAction}
      />
    </SafeAreaView>
  );
};

export default MarketplaceScreen;
