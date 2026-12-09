import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Bookmark, Tag } from 'lucide-react-native';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { Colors } from '../theme/tokens';
import { useI18n } from '../services/i18n';
import { CampaignItem, formatCampaignExpiry, translateCampaignCategory } from '../services/campaigns';
import { formatOfferPrice } from '../services/formatters';

interface CampaignCardProps {
  campaign: CampaignItem;
  onPressAction: () => void;
  onToggleSave?: () => void;
}

export default function CampaignCard({ campaign, onPressAction, onToggleSave }: CampaignCardProps) {
  const { ss, rs } = useResponsiveScale();
  const { language, t } = useI18n();

  const getCategoryColor = () => {
    switch (campaign.category?.toLowerCase()) {
      case 'data':
        return '#eff6ff';
      case 'airtime':
        return '#fef3c7';
      default:
        return '#f3f4f6';
    }
  };

  return (
    <View style={{
      backgroundColor: '#ffffff',
      borderRadius: ss(16),
      borderWidth: 1,
      borderColor: Colors.outline_variant,
      padding: ss(16),
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
      marginBottom: ss(12)
    }}>
      {/* Top Header Row */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: ss(8) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: rs(6), flexWrap: 'wrap', flex: 1 }}>
          <View style={{ padding: rs(6), borderRadius: rs(8), backgroundColor: getCategoryColor() }}>
            <Tag size={rs(18)} color="#111316" />
          </View>
          <Text style={{ fontSize: ss(11), fontWeight: '700', color: Colors.on_surface_variant, textTransform: 'uppercase' }}>
            {translateCampaignCategory(campaign.category, t)}
          </Text>
          {campaign.display_only ? (
            <Text accessibilityLabel={t('marketplace.informationOnly', 'Information only')} style={{ fontSize: ss(11), fontWeight: '700', color: Colors.primary }}>
              {t('marketplace.informationOnly', 'Information only')}
            </Text>
          ) : null}
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${campaign.saved ? t('home.removeSavedCampaign', 'Remove saved campaign') : t('home.saveCampaign', 'Save campaign')}: ${campaign.title}`}
          accessibilityState={{ selected: campaign.saved }}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          onPress={onToggleSave}
        >
          <Bookmark size={rs(20)} color={campaign.saved ? Colors.primary : Colors.outline} fill={campaign.saved ? Colors.primary : 'transparent'} />
        </TouchableOpacity>
      </View>

      {/* Title and Summary */}
      <Text style={{ fontSize: ss(16), fontWeight: '700', color: Colors.primary, marginBottom: ss(4) }}>
        {campaign.title}
      </Text>
      {campaign.summary ? (
        <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12), lineHeight: Math.max(20, ss(20)) }}>
          {campaign.summary}
        </Text>
      ) : null}
      {campaign.customer_copy_is_fallback ? (
        <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12) }}>
          {t('campaign.translationUnavailable', 'This item is shown in a fallback language. Activation is disabled until Tmcel provides complete copy in your selected language.')}
        </Text>
      ) : null}
      {campaign.benefit ? (
        <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.primary, marginBottom: ss(12), fontWeight: '700', lineHeight: Math.max(20, ss(20)) }}>
          {campaign.benefit}
        </Text>
      ) : null}
      {campaign.display_only && campaign.customer_eligible === null ? (
        <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12) }}>
          {t('campaign.eligibilityMayApply', 'Eligibility may apply.')}
        </Text>
      ) : null}
      {((campaign.price !== undefined && campaign.price !== null && campaign.currency) || campaign.validity || campaign.time_window) ? (
        <View style={{ gap: ss(4), marginBottom: ss(12) }}>
          {campaign.price !== undefined && campaign.price !== null && campaign.currency ? (
            <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant }}>
              {t('campaign.price', 'Price')}: {formatOfferPrice(campaign.price, campaign.currency, language)}
            </Text>
          ) : null}
          {campaign.validity ? (
            <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant }}>
              {t('campaign.validity', 'Validity')}: {campaign.validity}
            </Text>
          ) : null}
          {campaign.time_window ? (
            <Text style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant }}>
              {t('marketplace.timeWindow', 'Availability window')}: {campaign.time_window}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Divider */}
      <View style={{ height: 1, backgroundColor: Colors.outline_variant, marginBottom: ss(12) }} />

      {/* Footer Row */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: ss(8) }}>
        {campaign.expiry ? (
          <Text style={{ flexShrink: 1, fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant }}>
            {t('campaign.expiresShort', 'Expires')}: {formatCampaignExpiry(campaign.expiry, language)}
          </Text>
        ) : <View />}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${campaign.customer_action_enabled ? (campaign.cta_label || t('campaign.continueViaTmcel', 'Continue via Tmcel')) : t('campaign.viewDetails', 'View Details')}: ${campaign.title}`}
          onPress={onPressAction}
          style={{
            backgroundColor: Colors.cta_primary_bg,
            minHeight: 48,
            justifyContent: 'center',
            paddingVertical: ss(8),
            paddingHorizontal: ss(16),
            borderRadius: ss(8),
            flexShrink: 1,
          }}
        >
          <Text style={{ fontSize: Math.max(14, ss(14)), fontWeight: '700', color: Colors.cta_primary_text, textAlign: 'center' }}>
            {campaign.customer_action_enabled ? (campaign.cta_label || t('campaign.continueViaTmcel', 'Continue via Tmcel')) : t('campaign.viewDetails', 'View Details')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
