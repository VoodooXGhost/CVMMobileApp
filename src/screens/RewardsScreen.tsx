import React, { useEffect, useState } from 'react';
import { 
  View,
  Text,
  SafeAreaView,
  ScrollView, 
  TouchableOpacity, 
  ActivityIndicator,
  Image,
  Alert,
} from 'react-native';
import { MotiView } from 'moti';
import { 
  Flame, 
  ChevronRight, 
  Star,
  Zap,
  Gift,
  Sparkles
} from 'lucide-react-native';
import { useGetHomeDataQuery, useGetOffersDataQuery, useGetGamesDataQuery, usePlayGameMutation, useRedeemOfferMutation } from '../services/apiSlice';
import SpinWheelModal from '../components/SpinWheelModal';
import LoyaltyTierCard from '../components/LoyaltyTierCard';
import RewardCatalogCard from '../components/RewardCatalogCard';
import { shouldTrackImpression, track } from '../services/analytics';
import { useI18n } from '../services/i18n';
import { formatMznCurrency } from '../services/formatters';
import { getApiErrorCode, resolveLocalizedApiError } from '../services/apiErrors';
import { useBiometricAuth } from '../hooks/useBiometricAuth';
import { ensureWalletAccess } from '../services/walletAccess';
import { getGameByType, getPrimaryGame } from '../services/games';
import { resolveYmBalance } from '../services/loyalty';
import { isEmulatorLikeAndroidDevice } from '../services/deviceEnvironment';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useWindowSizeClass } from '../hooks/useWindowSizeClass';
import { getResponsiveLayout, getResponsiveSpacing } from '../theme/responsive';

const RewardsScreen = () => {
  const { language, t } = useI18n();
  const { data: homeResponse, isLoading: isHomeLoading } = useGetHomeDataQuery();
  const { data: offersResponse, isLoading: isOffersLoading } = useGetOffersDataQuery();
  const { data: gamesResponse } = useGetGamesDataQuery();
  const [playGame, { isLoading: isClaimingStreak }] = usePlayGameMutation();
  const [redeemOffer, { isLoading: isRedeeming }] = useRedeemOfferMutation();
  const [spinVisible, setSpinVisible] = useState(false);
  const { authenticate } = useBiometricAuth();
  const [selectedGame, setSelectedGame] = useState<any>(null);
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const useSafePhoneFlow = isEmulatorLikeAndroidDevice();

  const { ss, rs, width } = useResponsiveScale();
  const { sizeClass } = useWindowSizeClass();
  const layout = getResponsiveLayout(sizeClass);
  const spacing = getResponsiveSpacing(sizeClass);

  const homeData = homeResponse?.data || homeResponse || {};
  const { gamification, loyalty } = homeData;
  const offersData = offersResponse?.data || offersResponse || {};
  const { offers } = offersData;
  const safeOffers = Array.isArray(offers) ? offers : [];
  const gamesData = gamesResponse?.data || gamesResponse || {};
  const primaryGame = getPrimaryGame(gamesData);
  const streakGame = getGameByType(gamesData, 'daily_streak');

  useEffect(() => {
    track('screen_view', { name: 'rewards' }, { screen: 'rewards' });
  }, []);

  useEffect(() => {
    if (!selectedGame && primaryGame) {
      setSelectedGame(primaryGame);
    }
  }, [primaryGame?.id, primaryGame?.type]);

  useEffect(() => {
    safeOffers.slice(0, 10).forEach((offer: any) => {
      if (shouldTrackImpression(offer.id, 'rewards_featured')) {
        track(
          'offer_impression',
          { item_id: offer.id, placement: 'rewards_featured', category: offer.category },
          { screen: 'rewards', placement: 'rewards_featured' },
        );
      }
    });
  }, [safeOffers]);

  if (isHomeLoading || isOffersLoading) {
    return (
      <View className="flex-1 justify-center items-center bg-surface">
        <ActivityIndicator size="large" color="#111316" />
      </View>
    );
  }

  const handleRedeem = (offer: any) => {
    const itemId = Number(offer?.id);
    if (!Number.isFinite(itemId) || itemId <= 0) {
      Alert.alert(t('rewards.unavailable', 'Unavailable'), t('rewards.notRedeemable', 'This reward is not redeemable right now.'));
      return;
    }

    const prompt = t('rewards.redeemPrompt', 'Redeem {title} for {amount} YM?')
      .replace('{title}', String(offer.title))
      .replace('{amount}', offer.price.toLocaleString());
    
    Alert.alert(
      t('rewards.confirmRedemption', 'Confirm Redemption'),
      prompt,
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        { 
          text: 'Redeem', 
          onPress: async () => {
            if (useSafePhoneFlow) {
              Alert.alert(
                t('common.unavailable', 'Unavailable'),
                t(
                  'wallet.deviceUnsupportedSpendBody',
                  'This device profile does not submit live spend actions. Use a physical device to continue.',
                ),
              );
              return;
            }

            try {
              const accepted = await authenticate(t('wallet.stepUpPrompt', 'Authenticate to continue spending YM.'));
              if (!accepted) {
                return;
              }
              await ensureWalletAccess();
              await track(
                'redeem_start',
                { item_id: itemId, placement: 'rewards_featured' },
                { screen: 'rewards', placement: 'rewards_featured' },
              );
              await redeemOffer({ item_id: itemId }).unwrap();
              await track(
                'redeem_success',
                { item_id: itemId, placement: 'rewards_featured' },
                { screen: 'rewards', placement: 'rewards_featured' },
              );
              Alert.alert(t('common.success', 'Success'), t('rewards.redeemed', 'You have redeemed {title}!').replace('{title}', String(offer.title)));
            } catch (err: any) {
              const errorCode = getApiErrorCode(err);
              const errorMessage = resolveLocalizedApiError(t, err, t('rewards.redeemFail', 'Failed to redeem offer.'));
              await track(
                'redeem_fail',
                { item_id: itemId, reason: errorCode || err?.status || 'unknown' },
                { screen: 'rewards', placement: 'rewards_featured' },
              );
              Alert.alert(t('common.error', 'Error'), errorMessage);
            }
          }
        }
      ]
    );
  };

  const handleClaimDailyStreak = async () => {
    if (!streakGame) return;
    const gameId = streakGame.id;
    try {
      await track(
        'game_play_start',
        { game_id: gameId, game_type: 'daily_streak' },
        { screen: 'rewards', source: 'daily_streak_card' },
      );
      const response = await playGame({ game_id: gameId }).unwrap();
      const responseData = response?.data ?? response;
      await track(
        'game_play_success',
        { game_id: gameId, game_type: 'daily_streak', streak: responseData?.current_streak },
        { screen: 'rewards', source: 'daily_streak_card' },
      );
      Alert.alert(
        t('common.success', 'Success'),
        t('rewards.streakClaimed', 'Daily streak checked in. Your streak is now {count} day(s).')
          .replace('{count}', String(responseData?.current_streak ?? gamification?.current_streak ?? 1)),
      );
    } catch (err: any) {
      const errorCode = getApiErrorCode(err);
      const errorMessage = resolveLocalizedApiError(
        t,
        err,
        t('rewards.streakFail', 'Unable to update your streak right now.'),
      );
      await track(
        'game_play_fail',
        { game_id: gameId, game_type: 'daily_streak', reason: errorCode || err?.status || 'unknown' },
        { screen: 'rewards', source: 'daily_streak_card' },
      );
      Alert.alert(t('common.error', 'Error'), errorMessage);
    }
  };

  // Extract unique categories from offers
  const offerCategories = ['All', ...Array.from(new Set(safeOffers.map((o: any) => o.category).filter(Boolean)))];
  
  // Filter offers based on activeCategory
  const filteredOffers = activeCategory === 'All' 
    ? safeOffers 
    : safeOffers.filter((o: any) => o.category === activeCategory);

  const canSpinToday = gamification?.can_spin_today === true;

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <ScrollView contentContainerStyle={{ padding: spacing.md, paddingBottom: layout.tabBarHeight + spacing.xl }} showsVerticalScrollIndicator={false}>
        <View className="mb-sm">
          <Image source={require('../../TmcelLogo.png')} style={{ width: layout.logoWidth, height: layout.logoHeight, alignSelf: 'flex-start' }} resizeMode="contain" />
        </View>

        {/* 1. Header & Loyalty Tier Card */}
        <View className="flex-row justify-between items-center mb-md">
          <Text style={{ fontSize: ss(24) }} className="font-headline font-bold text-on-surface">{t('rewards.title', 'Rewards Hub')}</Text>
        </View>
        <LoyaltyTierCard loyalty={loyalty} />

        {/* Show streak controls only when CVM provides the state and its game. */}
        {gamification && streakGame && <TouchableOpacity
          activeOpacity={0.9}
          disabled={isClaimingStreak}
          onPress={handleClaimDailyStreak}
        >
          <MotiView
            from={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', damping: 15 }}
            className="bg-surface-container-lowest p-md rounded-xl mb-lg border border-outline-variant shadow-sm"
          >
            <View className="flex-row justify-between items-center mb-4">
            <View className="flex-row items-center">
              <Flame size={rs(20)} color="#ea580c" fill="#ea580c" />
              <View className="ml-3">
                <Text style={{ fontSize: ss(16) }} className="font-title font-bold text-on-surface">{gamification.current_streak} {t('rewards.dayStreak', 'Day Streak')}</Text>
              </View>
            </View>
            <View className="bg-amber-500/10 px-3 py-1 rounded-full">
              <Text style={{ fontSize: ss(10) }} className="font-label text-amber-600 font-bold uppercase tracking-wider">
                {isClaimingStreak ? t('common.loading', 'Loading') : t('rewards.claimStreak', 'Check in')}
              </Text>
            </View>
            </View>
          
            <View className="flex-row justify-between items-center px-1">
            {Array.from({ length: Math.min(gamification.milestone_target, 30) }, (_, index) => index + 1).map((day) => {
              const active = day <= gamification.current_streak;
              const isToday = day === gamification.current_streak;
              return (
                <View key={day} className="items-center gap-1.5">
                  <View 
                    style={[
                      { width: rs(34), height: rs(34) },
                      active ? { backgroundColor: '#ffcc00' } : null,
                      isToday ? { borderWidth: 2, borderColor: '#ea580c' } : null
                    ]}
                    className="rounded-full bg-surface-container-high justify-center items-center"
                  >
                    <Text style={{ fontSize: ss(11) }} className={`font-label text-on-surface ${
                      active ? 'text-[#1c1600] font-black' : 'opacity-50'
                    }`}>{day}</Text>
                  </View>
                  <Text style={{ fontSize: ss(10) }} className={`font-caption text-on-surface-variant font-bold ${active ? 'text-primary' : ''}`}>D{day}</Text>
                </View>
              );
            })}
            </View>
            <View className="flex-row items-center mt-4 pt-3 border-t border-outline-variant gap-2">
            <Zap size={rs(12)} color="#ea580c" fill="#ea580c" />
            <Text style={{ fontSize: ss(10) }} className="font-caption font-semibold text-on-surface-variant">
               {t('rewards.streakMilestone', 'Next streak milestone: Day {day}').replace('{day}', String(gamification.milestone_target))}
            </Text>
            </View>
          </MotiView>
        </TouchableOpacity>}

        {/* 3. Spin-the-Wheel Hero Section */}
        <MotiView
          from={{ opacity: 0, translateY: 15 }}
          animate={{ opacity: 1, translateY: 0 }}
          transition={{ type: 'spring', damping: 15, delay: 100 }}
          className="mb-lg"
        >
          <TouchableOpacity 
            style={{ height: width * 0.44 }} 
            className="bg-primary-container rounded-2xl flex-row overflow-hidden shadow-md relative active:opacity-95" 
            onPress={() => setSpinVisible(true)}
            disabled={!primaryGame}
          >
            <View className="flex-1 p-5 justify-center z-10">
              <View className="flex-row items-center gap-2 mb-1">
                <Sparkles size={rs(16)} color="#1c1600" />
                <Text style={{ fontSize: ss(11) }} className="font-label text-[#1c1600] uppercase tracking-wider font-black">
                  Daily Challenge
                </Text>
              </View>
              <Text style={{ fontSize: ss(22) }} className="font-headline font-black text-[#1c1600]">{primaryGame?.title ?? t('rewards.gameUnavailable', 'No games available right now')}</Text>
              <Text style={{ fontSize: ss(13) }} className="font-body text-[#1c1600] opacity-80 mt-0.5">
                {primaryGame?.subtitle ?? primaryGame?.description ?? t('rewards.gameTermsUnavailable', 'Reward details will appear when provided by Tmcel.')}
              </Text>
              
              <View style={{ minHeight: rs(34) }} className="bg-[#1c1600] px-5 rounded-lg mt-4 align-self-start justify-center shadow-sm">
                <Text style={{ fontSize: ss(10) }} className="font-title text-white font-black uppercase tracking-widest">
                  {canSpinToday && primaryGame ? t('rewards.spinNow', 'SPIN NOW') : t('rewards.unavailable', 'UNAVAILABLE')}
                </Text>
              </View>
            </View>
            
            {/* Background design elements */}
            <View className="absolute -right-10 -bottom-10 opacity-15 rotate-12">
               <Star size={rs(140)} color="#1c1600" fill="#1c1600" />
            </View>
          </TouchableOpacity>
        </MotiView>

        {/* 4. CVM-backed redemption catalogue */}
        <View className="mb-lg">
          <View className="flex-row justify-between items-center mb-md">
            <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface">{t('rewards.featured', 'Featured Rewards')}</Text>
          </View>

          {/* Filter Pills Category Row */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-row mb-md">
            {offerCategories.map((cat) => (
              <TouchableOpacity
                key={cat}
                onPress={() => setActiveCategory(cat)}
                className={`px-4 py-1.5 rounded-full mr-2 border ${
                  activeCategory === cat 
                    ? 'bg-[#1c1600] border-[#1c1600]' 
                    : 'bg-surface-container-low border-outline-variant'
                }`}
              >
                <Text 
                  style={{ fontSize: ss(11) }} 
                  className={`font-label font-bold uppercase tracking-wider ${
                    activeCategory === cat ? 'text-white' : 'text-on-surface-variant'
                  }`}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          
          {/* Catalog list */}
          <View>
            {filteredOffers.length > 0 ? (
              filteredOffers.map((offer: any) => (
                <RewardCatalogCard
                  key={offer.id}
                  title={offer.title}
                  price={offer.price}
                  category={offer.category}
                  imageUrl={offer.image_url}
                  disabled={isRedeeming}
                  onRedeem={() => {
                    track(
                      'offer_click',
                      { item_id: offer.id, placement: 'rewards_featured' },
                      { screen: 'rewards', placement: 'rewards_featured' },
                    );
                    handleRedeem(offer);
                  }}
                />
              ))
            ) : (
              <View className="bg-surface-container-lowest p-xl rounded-xl border border-outline-variant items-center justify-center">
                <Gift size={rs(32)} color="rgba(26, 28, 28, 0.4)" />
                <Text style={{ fontSize: ss(13) }} className="font-body text-on-surface-variant opacity-60 mt-2 text-center">
                  No rewards available in this category.
                </Text>
              </View>
            )}
          </View>
        </View>

        <SpinWheelModal 
          visible={spinVisible} 
          onClose={() => setSpinVisible(false)} 
          game={selectedGame || primaryGame}
          canSpinToday={canSpinToday}
        />
      </ScrollView>
    </SafeAreaView>
  );
};

export default RewardsScreen;
