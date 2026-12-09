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
  Star,
  Zap,
  Gift,
  Sparkles
} from 'lucide-react-native';
import { useGetHomeDataQuery, useGetGamesDataQuery, usePlayGameMutation } from '../services/apiSlice';
import SpinWheelModal from '../components/SpinWheelModal';
import LoyaltyTierCard from '../components/LoyaltyTierCard';
import { track } from '../services/analytics';
import { useI18n } from '../services/i18n';
import { getApiErrorCode, resolveLocalizedApiError } from '../services/apiErrors';
import { getGameByType, getPrimaryGame } from '../services/games';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useWindowSizeClass } from '../hooks/useWindowSizeClass';
import { getResponsiveLayout, getResponsiveSpacing } from '../theme/responsive';

const RewardsScreen = () => {
  const { t } = useI18n();
  const { data: homeResponse, isLoading: isHomeLoading, error: homeError, refetch: refetchHome } = useGetHomeDataQuery();
  const { data: gamesResponse, isLoading: isGamesLoading, error: gamesError, refetch: refetchGames } = useGetGamesDataQuery();
  const [playGame, { isLoading: isClaimingStreak }] = usePlayGameMutation();
  const [spinVisible, setSpinVisible] = useState(false);
  const [selectedGame, setSelectedGame] = useState<any>(null);

  const { ss, rs, width } = useResponsiveScale();
  const { sizeClass } = useWindowSizeClass();
  const layout = getResponsiveLayout(sizeClass);
  const spacing = getResponsiveSpacing(sizeClass);

  const homeData = homeResponse?.data || homeResponse || {};
  const { gamification, loyalty } = homeData;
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

  if (isHomeLoading) {
    return (
      <View className="flex-1 justify-center items-center bg-surface">
        <ActivityIndicator size="large" color="#111316" />
      </View>
    );
  }

  const handleClaimDailyStreak = async () => {
    if (!streakGame || homeError) return;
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

  const canSpinToday = !homeError && gamification?.can_spin_today === true;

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
        <LoyaltyTierCard loyalty={homeError ? null : loyalty} />

        {(homeError || gamesError) && (
          <View accessibilityRole="alert" className="mb-lg rounded-xl border border-outline-variant bg-surface-container-lowest p-md">
            <Text className="font-body text-[14px] text-on-surface">
              {t('rewards.loadError', 'Rewards could not be loaded. Check your connection and try again.')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('rewards.retry', 'Retry rewards')}
              style={{ minHeight: 48, justifyContent: 'center' }}
              onPress={() => {
                if (homeError) void refetchHome();
                if (gamesError) void refetchGames();
              }}
              className="mt-sm self-start rounded-full bg-primary px-lg"
            >
              <Text className="font-label font-bold text-white">{t('common.retry', 'Retry')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Show streak controls only when CVM provides the state and its game. */}
        {!homeError && gamification && streakGame && <TouchableOpacity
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
            disabled={!primaryGame || isGamesLoading}
          >
            <View className="flex-1 p-5 justify-center z-10">
              <View className="flex-row items-center gap-2 mb-1">
                <Sparkles size={rs(16)} color="#1c1600" />
                <Text style={{ fontSize: ss(11) }} className="font-label text-[#1c1600] uppercase tracking-wider font-black">
                  {t('rewards.dailyChallenge', 'Daily challenge')}
                </Text>
              </View>
              <Text style={{ fontSize: ss(22) }} className="font-headline font-black text-[#1c1600]">{primaryGame?.title ?? (isGamesLoading ? t('rewards.gamesLoading', 'Loading games...') : t('rewards.gameUnavailable', 'No games available right now'))}</Text>
              <Text style={{ fontSize: ss(13) }} className="font-body text-[#1c1600] opacity-80 mt-0.5">
                {primaryGame?.subtitle ?? primaryGame?.description ?? t('rewards.gameTermsUnavailable', 'Reward details will appear when provided by Tmcel.')}
              </Text>
              
              <View style={{ minHeight: rs(34) }} className="bg-[#1c1600] px-5 rounded-lg mt-4 align-self-start justify-center shadow-sm">
                <Text style={{ fontSize: ss(10) }} className="font-title text-white font-black uppercase tracking-widest">
                  {isGamesLoading ? t('common.loading', 'Loading') : canSpinToday && primaryGame ? t('rewards.spinNow', 'SPIN NOW') : t('rewards.unavailable', 'UNAVAILABLE')}
                </Text>
              </View>
            </View>
            
            {/* Background design elements */}
            <View className="absolute -right-10 -bottom-10 opacity-15 rotate-12">
               <Star size={rs(140)} color="#1c1600" fill="#1c1600" />
            </View>
          </TouchableOpacity>
        </MotiView>

        {/* Never map prepaid offers to YM redemption without a dedicated CVM rewards contract. */}
        <View className="mb-lg">
          <View className="flex-row justify-between items-center mb-md">
            <Text style={{ fontSize: ss(18) }} className="font-title font-bold text-on-surface">{t('rewards.featured', 'Featured Rewards')}</Text>
          </View>
          <View className="bg-surface-container-lowest p-xl rounded-xl border border-outline-variant items-center justify-center">
            <Gift size={rs(32)} color="rgba(26, 28, 28, 0.4)" />
            <Text style={{ fontSize: Math.max(14, ss(14)) }} className="font-body text-on-surface-variant mt-2 text-center">
              {t('rewards.catalogUnavailable', 'Redeemable rewards are unavailable until Tmcel publishes a dedicated YelloMola catalogue.')}
            </Text>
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
