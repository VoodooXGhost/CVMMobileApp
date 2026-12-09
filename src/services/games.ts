export type MobileGameType = 'spin_wheel' | 'mystery_box' | 'daily_streak' | string;

export interface MobileGame {
  id: string | number;
  type: MobileGameType;
  title: string;
  subtitle?: string;
  description?: string;
  active?: boolean;
  spin_cost?: number;
  reward_pool?: unknown;
  cooldown?: number;
}

export interface MobileGamificationState {
  current_streak: number;
  milestone_target: number;
  can_spin_today: boolean;
  last_spin_date: string | null;
}

// Gamification is actionable state, so do not infer eligibility or milestones
// when CVM omits part of its authoritative response.
export const normalizeGamificationPayload = (raw: any): MobileGamificationState | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (
    raw.current_streak === null || raw.current_streak === undefined || raw.current_streak === ''
    || raw.milestone_target === null || raw.milestone_target === undefined || raw.milestone_target === ''
  ) return null;
  const streak = Number(raw.current_streak);
  const target = Number(raw.milestone_target);
  if (
    !Number.isInteger(streak) || streak < 0
    || !Number.isInteger(target) || target <= 0
    || typeof raw.can_spin_today !== 'boolean'
  ) return null;

  return {
    current_streak: streak,
    milestone_target: target,
    can_spin_today: raw.can_spin_today,
    last_spin_date: typeof raw.last_spin_date === 'string' ? raw.last_spin_date : null,
  };
};

const normalizeGame = (game: any): MobileGame | null => {
  const id = game?.id ?? game?.game_id;
  const type = game?.type ?? game?.game_type ?? game?.category;
  const title = game?.title ?? game?.name;
  if (
    (typeof id !== 'string' && typeof id !== 'number') || !String(id).trim() ||
    typeof type !== 'string' || !type.trim() ||
    typeof title !== 'string' || !title.trim() ||
    (game?.active !== undefined && typeof game.active !== 'boolean')
  ) return null;

  return {
    id,
    type: type.trim(),
    title: title.trim(),
    subtitle: typeof game?.subtitle === 'string' && game.subtitle.trim() ? game.subtitle.trim() : undefined,
    description: typeof game?.description === 'string' && game.description.trim() ? game.description.trim() : undefined,
    active: game?.active !== false,
    spin_cost: Number.isFinite(Number(game?.spin_cost)) ? Number(game.spin_cost) : undefined,
    reward_pool: game?.reward_pool,
    cooldown: Number.isFinite(Number(game?.cooldown)) ? Number(game.cooldown) : undefined,
  };
};

export const normalizeGamesPayload = (raw: any) => {
  const source = raw?.data ?? raw ?? {};
  const gamification = source.gamification ?? {};
  const gamesSource = source.games ?? source.active_games ?? source.catalog ?? source.items ?? [];
  const games = Array.isArray(gamesSource)
    ? gamesSource.map(normalizeGame).filter((game): game is MobileGame => game !== null)
    : [];
  const activeGames = games.filter((game) => game.active !== false);

  if (activeGames.length > 0) {
    return {
      games,
      active_games: activeGames,
      primary_game:
        activeGames.find((game) => game.type === 'spin_wheel') ?? activeGames[0] ?? null,
      source: 'backend',
    };
  }

  return {
    games: [],
    active_games: [],
    primary_game: null,
    source: 'backend',
  };
};

export const getPrimaryGame = (gamesPayload: any) => {
  const activeGames = Array.isArray(gamesPayload?.active_games) ? gamesPayload.active_games : [];
  return (
    activeGames.find((game: MobileGame) => game.type === 'spin_wheel') ??
    activeGames[0] ??
    gamesPayload?.primary_game ??
    null
  );
};

export const getGameByType = (gamesPayload: any, type: MobileGameType) => {
  const activeGames = Array.isArray(gamesPayload?.active_games) ? gamesPayload.active_games : [];
  return activeGames.find((game: MobileGame) => game.type === type) ?? null;
};
