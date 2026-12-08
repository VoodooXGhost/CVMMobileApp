export type AppLanguagePreference = 'en' | 'pt';

/** Respect an explicit saved choice; first-time installs use the Mozambique-first default. */
export const resolveAppLanguage = (stored: string | null | undefined): AppLanguagePreference =>
  stored === 'en' || stored === 'pt' ? stored : 'pt';
