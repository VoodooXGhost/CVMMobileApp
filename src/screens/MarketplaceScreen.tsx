import React, { useEffect, useState } from 'react';
import { View, Text, SafeAreaView, ScrollView, TouchableOpacity, Image, ActivityIndicator } from 'react-native';
import { MotiView } from 'moti';
import { useGetCampaignsDataQuery, useGetCvmMarketplaceQuery } from '../services/apiSlice';
import { track } from '../services/analytics';
import { useI18n } from '../services/i18n';
import { formatOfferPrice } from '../services/formatters';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useWindowSizeClass } from '../hooks/useWindowSizeClass';
import { getResponsiveLayout, getResponsiveSpacing } from '../theme/responsive';

// New Components
import CampaignCard from '../components/CampaignCard';
import CampaignDetailModal from '../components/CampaignDetailModal';
import {
  CampaignItem,
  getMarketplaceFeedStates,
  normalizeCampaignFeed,
  resolveCustomerMarketplaceOffers,
  filterCustomerItemsByCategory,
  translateCampaignCategory,
  normalizeOfferAsCampaignItem,
  unwrapMarketplacePayload,
  loadCampaignFavorites,
  saveCampaignFavorites,
} from '../services/campaigns';
import { useCampaignUssdAction } from '../hooks/useCampaignUssdAction';

/**
 * MarketplaceScreen Component
 * 
 * Customer marketplace for viewing safe CVM-driven campaigns and offers.
 */
const MarketplaceScreen = () => {
  const { language, t } = useI18n();
  const { data: marketplaceData, isLoading: offersAreLoading, isFetching: offersAreFetching, error: offersHaveError, refetch } = useGetCvmMarketplaceQuery();
  const { data: campaignFeed, isLoading: campaignsAreLoading, isFetching: campaignsAreFetching, error: campaignsHaveError, refetch: refetchCampaigns } = useGetCampaignsDataQuery();
  const allCategoryLabel = t('common.all', 'All');
  const [activeCategory, setActiveCategory] = useState('all');
  const [selectedCampaign, setSelectedCampaign] = useState<any | null>(null);
  const [campaignFavorites, setCampaignFavorites] = useState<Record<string, boolean>>({});
  const handleCampaignCustomerAction = useCampaignUssdAction('marketplace');

  const { ss, rs, width } = useResponsiveScale();
  const { sizeClass } = useWindowSizeClass();
  const layout = getResponsiveLayout(sizeClass);
  const spacing = getResponsiveSpacing(sizeClass);

  const campaignPayload = unwrapMarketplacePayload(campaignFeed);
  const safeOffers = resolveCustomerMarketplaceOffers(marketplaceData, Boolean(offersHaveError));
  const safeCampaigns: CampaignItem[] = normalizeCampaignFeed({
    campaigns: campaignsHaveError ? [] : campaignPayload?.campaigns,
  }).campaigns;
  const feedStates = getMarketplaceFeedStates({
    campaignIsFetching: campaignsAreFetching || campaignsAreLoading,
    campaignIsError: Boolean(campaignsHaveError),
    campaignCount: safeCampaigns.length,
    offersAreFetching: offersAreFetching || offersAreLoading,
    offersHaveError: Boolean(offersHaveError),
    offerCount: safeOffers.length,
  });
  const visibleCategories = Array.from(new Set([
    ...safeOffers.map((offer) => offer.category),
    ...safeCampaigns.map((campaign) => campaign.category),
  ].filter(Boolean)));
  const categoryOptions = [
    { key: 'all', label: allCategoryLabel },
    ...visibleCategories.map((category: string) => ({
      key: category.toLowerCase(),
      label: translateCampaignCategory(category, t),
    })),
  ];

  const refreshFeeds = () => {
    void refetch();
    void refetchCampaigns();
  };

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

  const cardWidth = (width - spacing.md * 2 - spacing.md) / 2;

  // Filter content based on active category
  const filteredOffers = filterCustomerItemsByCategory(safeOffers, activeCategory);
  const filteredCampaigns = filterCustomerItemsByCategory(safeCampaigns, activeCategory);

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: layout.tabBarHeight + spacing.xl }}>
        <View className="mb-sm">
          <Image source={require('../../TmcelLogo.png')} style={{ width: layout.logoWidth, height: layout.logoHeight, alignSelf: 'flex-start' }} resizeMode="contain" />
        </View>
        <Text style={{ fontSize: ss(24) }} className="font-headline font-bold text-on-surface">{t('marketplace.title', 'Marketplace')}</Text>
        <Text style={{ fontSize: ss(14) }} className="font-body text-on-surface-variant mb-lg opacity-70">
          {t('marketplace.subtitle', 'Exclusive Tmcel deals and promotions tailored for you.')}
        </Text>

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

        {/* Campaigns Feed Section (from CVM) */}
        {(feedStates.campaigns !== 'empty' || filteredCampaigns.length > 0) && (
          <View className="mb-lg">
            <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.campaigns', 'Campaigns & Deals')}
            </Text>
            {feedStates.campaigns === 'error' ? (
              <View className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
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
              <View className="items-center rounded-xl bg-surface-container-lowest p-lg">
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
        {(feedStates.offers !== 'empty' || filteredOffers.length > 0) && (
          <View>
            <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface mb-md">
              {t('marketplace.featuredOffers', 'Featured Offers')}
            </Text>
            {feedStates.offers === 'error' ? (
              <View className="items-center rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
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
              <View className="items-center rounded-xl bg-surface-container-lowest p-lg">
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
                      <Text style={{ fontSize: ss(9) }} className="text-[#15803D] font-bold uppercase">{product.promo_badge}</Text>
                    </View>
                  )}

                  <View className="items-center justify-center my-md">
                    <View style={{ width: rs(40), height: rs(40) }} className="rounded-full bg-primary-container justify-center items-center">
                      <Text style={{ fontSize: ss(18) }}>🎁</Text>
                    </View>
                  </View>

                  <View>
                    <Text style={{ fontSize: ss(13) }} className="font-title font-black text-on-surface mb-1" numberOfLines={2}>
                      {product.title}
                    </Text>
                    {product.discount_pct && (
                      <Text style={{ fontSize: ss(11) }} className="text-secondary font-bold mb-2">
                        {product.discount_pct}% OFF
                      </Text>
                    )}
                    <Text style={{ fontSize: ss(14) }} className="font-display font-black text-on-surface mb-md">
                      {formatOfferPrice(product.price, product.currency, language)}
                    </Text>
                    
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`${product.customer_action_enabled ? product.cta_label : t('campaign.viewDetails', 'View Details')}: ${product.title}`}
                      style={{ minHeight: 48 }}
                      onPress={() => handleViewOffer(product)}
                      className="bg-primary rounded-lg justify-center items-center active:bg-primary-container"
                    >
                      <Text style={{ fontSize: ss(12) }} className="font-black text-white">
                          {product.customer_action_enabled ? product.cta_label : t('campaign.viewDetails', 'View Details')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </MotiView>
              ))}
            </View>}
          </View>
        )}

        {feedStates.campaigns === 'empty' && feedStates.offers === 'empty' && (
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
      </ScrollView>

      {/* Campaign Bottom Sheet Detail Modal */}
      <CampaignDetailModal
        visible={selectedCampaign !== null}
        onClose={() => setSelectedCampaign(null)}
        campaign={selectedCampaign}
        onCustomerAction={handleCampaignCustomerAction}
      />
    </SafeAreaView>
  );
};

export default MarketplaceScreen;
