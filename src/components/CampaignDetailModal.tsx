import React from 'react';
import { ScrollView, View, Text, Modal, TouchableOpacity } from 'react-native';
import { X } from 'lucide-react-native';
import { AppButton } from './Primitives';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useI18n } from '../services/i18n';
import { formatOfferPrice } from '../services/formatters';
import { Colors } from '../theme/tokens';
import { CampaignItem, formatCampaignExpiry, translateCampaignCategory } from '../services/campaigns';

interface CampaignDetailModalProps {
  visible: boolean;
  onClose: () => void;
  campaign: CampaignItem | null;
  onCustomerAction?: (campaign: CampaignItem) => void;
}

export default function CampaignDetailModal({ visible, onClose, campaign, onCustomerAction }: CampaignDetailModalProps) {
  const { t, language } = useI18n();
  const { ss } = useResponsiveScale();

  if (!campaign) return null;

  const hasCustomerAction = campaign.customer_action_enabled && campaign.action_type === 'ussd' && Boolean(onCustomerAction);
  const actionUnavailableCopy = campaign.customer_action_unavailable_reason === 'localization_missing'
    ? ''
    : campaign.customer_action_unavailable_reason === 'stale'
    ? t('campaign.actionNeedsRefresh', 'Refresh the offer to confirm it is still available. Activation is temporarily disabled.')
    : campaign.customer_action_unavailable_reason === 'removed'
      ? t('campaign.actionNoLongerAvailable', 'This offer is no longer available. No activation was started.')
      : campaign.customer_action_unavailable_reason === 'not_approved'
        ? t('campaign.actionNotApproved', 'Activation is not available for this offer right now.')
        : '';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: Colors.surface, borderTopLeftRadius: ss(24), borderTopRightRadius: ss(24), padding: ss(24), maxHeight: '86%' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: ss(20) }}>
            <Text style={{ fontSize: ss(18), fontWeight: '700', color: Colors.primary }}>
              {t('campaign.details', 'Campaign / Offer Details')}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t('common.close', 'Close')}
              style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
              onPress={onClose}
            >
              <X size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <Text accessibilityRole="header" style={{ fontSize: ss(20), fontWeight: '700', color: Colors.primary, marginBottom: ss(8) }}>
              {campaign.title}
            </Text>

            {campaign.summary ? (
              <Text style={{ fontSize: ss(14), color: Colors.on_surface, marginBottom: ss(16) }}>
                {campaign.summary}
              </Text>
            ) : null}

            {campaign.customer_copy_is_fallback ? (
              <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12) }}>
                {t('campaign.translationUnavailable', 'This item is shown in a fallback language. Activation is disabled until Tmcel provides complete copy in your selected language.')}
              </Text>
            ) : null}

            {campaign.display_only && campaign.item_kind !== 'offer' ? (
              <Text accessibilityRole="summary" style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12) }}>
                {t('marketplace.informationOnly', 'Information only')}
              </Text>
            ) : null}

            <View style={{ backgroundColor: Colors.surface_container_high, borderRadius: ss(12), padding: ss(16), gap: ss(12), marginBottom: ss(16) }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ss(12) }}>
              <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                {t('campaign.category', 'Category')}
              </Text>
              <Text style={{ flex: 1, textAlign: 'right', fontSize: Math.max(14, ss(12)), fontWeight: '700', color: Colors.primary }}>
                {translateCampaignCategory(campaign.category, t)}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                {t('campaign.eligibility', 'Eligibility')}
              </Text>
              <Text style={{ flex: 1, textAlign: 'right', fontSize: Math.max(14, ss(12)), fontWeight: '700', color: Colors.primary }}>
                {campaign.customer_eligible === true
                  ? t('campaign.eligibleForYou', 'Available to you.')
                  : campaign.customer_eligible === false
                    ? t('campaign.notAvailable', 'Not currently available.')
                    : t('campaign.eligibilityMayApply', 'Eligibility may apply.')}
              </Text>
            </View>
            {campaign.benefit ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ss(12) }}>
                <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.benefit', 'Benefit')}
                </Text>
                <Text style={{ flex: 1, textAlign: 'right', fontSize: Math.max(14, ss(12)), fontWeight: '700', color: Colors.primary }}>
                  {campaign.benefit}
                </Text>
              </View>
            ) : null}
            {campaign.price !== undefined ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ss(12) }}>
                <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.price', 'Price')}
                </Text>
                <Text style={{ flex: 1, textAlign: 'right', fontSize: Math.max(14, ss(12)), fontWeight: '700', color: Colors.primary }}>
                  {formatOfferPrice(campaign.price, campaign.currency, language)}
                </Text>
              </View>
            ) : null}
            {campaign.validity ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ss(12) }}>
                <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.validity', 'Validity')}
                </Text>
                <Text style={{ flex: 1, textAlign: 'right', fontSize: Math.max(14, ss(12)), fontWeight: '700', color: Colors.primary }}>
                  {campaign.validity}
                </Text>
              </View>
            ) : null}
            {campaign.restrictions ? (
              <View style={{ gap: ss(4) }}>
                <Text style={{ fontSize: Math.max(14, ss(12)), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.restrictions', 'Restrictions')}
                </Text>
                <Text style={{ fontSize: ss(14), fontWeight: '700', color: Colors.primary }}>
                  {campaign.restrictions}
                </Text>
              </View>
            ) : null}
            {campaign.time_window ? (
              <View style={{ gap: ss(4) }}>
                <Text style={{ fontSize: ss(12), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('marketplace.timeWindow', 'Tmcel time window (purpose and timezone not specified)')}
                </Text>
                <Text style={{ fontSize: ss(14), fontWeight: '700', color: Colors.primary }}>
                  {campaign.time_window}
                </Text>
              </View>
            ) : null}
            {campaign.menu_instructions ? (
              <View style={{ gap: ss(4) }}>
                <Text style={{ fontSize: ss(12), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.menuInstructions', 'Phone menu instructions')}
                </Text>
                <Text style={{ fontSize: ss(13), fontWeight: '600', color: Colors.primary }}>
                  {campaign.menu_instructions}
                </Text>
              </View>
            ) : null}
            {campaign.expiry ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: ss(12), fontWeight: '600', color: Colors.on_surface_variant }}>
                  {t('campaign.expires', 'Expires On')}
                </Text>
                <Text style={{ fontSize: ss(12), fontWeight: '700', color: Colors.primary }}>
                  {formatCampaignExpiry(campaign.expiry, language)}
                </Text>
              </View>
            ) : null}
            </View>

            {actionUnavailableCopy ? (
              <Text accessibilityRole="alert" style={{ fontSize: Math.max(14, ss(14)), color: Colors.on_surface_variant, marginBottom: ss(12) }}>
                {actionUnavailableCopy}
              </Text>
            ) : null}

            {hasCustomerAction ? (
              <AppButton
                label={campaign.cta_label || t('campaign.continueViaTmcel', 'Continue via Tmcel')}
                onPress={() => onCustomerAction?.(campaign)}
              />
            ) : (
              <AppButton label={t('common.close', 'Close')} onPress={onClose} />
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
