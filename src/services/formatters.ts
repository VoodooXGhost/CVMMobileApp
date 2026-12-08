import { AppLanguage } from './i18n';

const currencyLocaleByLanguage: Record<AppLanguage, string> = {
  en: 'en-MZ',
  pt: 'pt-MZ',
};

export const formatMznCurrency = (value: unknown, language: AppLanguage = 'en') => {
  const numericValue =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.replace(/[^0-9.-]/g, ''))
        : 0;

  const safeValue = Number.isFinite(numericValue) ? numericValue : 0;

  return new Intl.NumberFormat(currencyLocaleByLanguage[language], {
    style: 'currency',
    currency: 'MZN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeValue);
};

/** Formats CVM offer amounts using the supplied unit; unknown currencies are never labeled MZN. */
export const formatOfferPrice = (value: unknown, currency: unknown, language: AppLanguage = 'en') => {
  const numericValue = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number(value.replace(/[^0-9.-]/g, ''))
      : Number.NaN;
  if (!Number.isFinite(numericValue)) return '';

  const unit = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (unit === 'MZN') return formatMznCurrency(numericValue, language);

  const formattedValue = new Intl.NumberFormat(currencyLocaleByLanguage[language], {
    maximumFractionDigits: 2,
  }).format(numericValue);
  if (unit === 'POINTS') return `${formattedValue} ${language === 'pt' ? 'pontos' : 'points'}`;
  return unit ? `${formattedValue} ${unit}` : formattedValue;
};

/** Uses customer-facing Meticais notation while retaining the API's currency code upstream. */
export const formatServiceCurrency = (value: unknown, currency: unknown, language: AppLanguage = 'en') => {
  const numericValue = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number(value.replace(/[^0-9.-]/g, ''))
      : Number.NaN;
  if (!Number.isFinite(numericValue)) return '';

  const locale = currencyLocaleByLanguage[language];
  const formattedValue = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(numericValue);
  const unit = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  return unit === 'MZN' ? `${formattedValue} MT` : unit ? `${formattedValue} ${unit}` : formattedValue;
};

/** Explicit accessibility labels replace descendant text, so include the offer's visible value. */
export const buildMarketplaceOfferAccessibilityLabel = (offer: {
  actionLabel: string;
  title?: unknown;
  benefit?: unknown;
  price?: unknown;
  currency?: unknown;
  validity?: unknown;
  availabilityWindow?: unknown;
  promoBadge?: unknown;
  discountPercent?: unknown;
  discountSuffix?: unknown;
  language?: AppLanguage;
}) => {
  const price = formatOfferPrice(offer.price, offer.currency, offer.language);
  const discountValue = typeof offer.discountPercent === 'number'
    ? offer.discountPercent
    : typeof offer.discountPercent === 'string'
      ? Number(offer.discountPercent)
      : Number.NaN;
  const discount = Number.isFinite(discountValue) && discountValue > 0
    ? `${discountValue}% ${typeof offer.discountSuffix === 'string' ? offer.discountSuffix : ''}`.trim()
    : '';

  return [offer.actionLabel, offer.title, offer.promoBadge, discount, offer.benefit, price, offer.validity, offer.availabilityWindow]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .map((part) => part.trim())
    .join('. ');
};
