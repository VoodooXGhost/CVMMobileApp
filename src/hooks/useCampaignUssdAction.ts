import { useCallback } from 'react';
import { Alert } from 'react-native';
import {
  CampaignItem,
  performCampaignUssdHandoff,
} from '../services/campaigns';
import {
  useCreateCampaignActionAttemptMutation,
  useUpdateCampaignActionAttemptMutation,
} from '../services/apiSlice';
import { useI18n } from '../services/i18n';
import { track } from '../services/analytics';
import { openUssdDialer, UssdDialerUnavailableError } from '../services/ussdDialer';

/** Confirms customer intent, records it in CVM, then opens only CVM-approved USSD. */
export const useCampaignUssdAction = (screen: 'home' | 'marketplace') => {
  const { t } = useI18n();
  const [createAttempt] = useCreateCampaignActionAttemptMutation();
  const [updateAttempt] = useUpdateCampaignActionAttemptMutation();

  const confirm = useCallback((item: CampaignItem) => {
    if (!item.customer_action_enabled || item.action_type !== 'ussd') return;
    const idempotencyKey = `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

    const continueToPhoneMenu = async () => {
      try {
        await performCampaignUssdHandoff(item, {
          createAttempt: (body) => createAttempt(body).unwrap(),
          updateAttempt: (attemptId, body) =>
            updateAttempt({ attemptId, status: body.status }).unwrap(),
          openDialer: openUssdDialer,
          idempotencyKey,
        });
        track(
          'campaign_ussd_handoff_requested',
          { item_id: item.id, item_kind: item.item_kind ?? 'campaign' },
          { screen, placement: 'campaign_details' },
        );
        Alert.alert(
          t('common.done', 'Done'),
          t('campaign.ussdHandoffOpened', 'The Tmcel phone menu was opened. Follow its instructions to continue. This app cannot confirm whether the offer was activated.'),
        );
      } catch (error: any) {
        if (error?.campaignActionStage === 'record') {
          Alert.alert(
            t('common.error', 'Error'),
            t('campaign.ussdAttemptRecordFailed', 'We could not record your request with CVM, so the phone menu was not opened. Retry?'),
            [
              { text: t('common.cancel', 'Cancel'), style: 'cancel' },
              { text: t('common.retry', 'Retry'), onPress: () => { void continueToPhoneMenu(); } },
            ],
          );
          return;
        }
        const unavailableMessage = error instanceof UssdDialerUnavailableError || error?.code === 'ussd_dialer_unavailable'
          ? `${t('campaign.ussdHandoffUnavailable', 'Este dispositivo não tem uma aplicação de telefone para abrir o menu USSD. Tente num telemóvel com SIM Tmcel.')}\n\n${t('campaign.ussdTargetLabel', 'Código USSD da Tmcel')}: ${error.ussdCode}`
          : t('campaign.ussdHandoffFailed', 'Não foi possível abrir o menu USSD. Nenhuma compra foi confirmada.');
        Alert.alert(
          t('common.error', 'Error'),
          unavailableMessage,
        );
      }
    };

    const confirmationBody = [
      t('campaign.confirmUssdBody', 'This action will open the Tmcel phone menu. The app will record your confirmed attempt first. Opening the menu does not confirm a purchase or activation.'),
      item.action_payload.ussd_code
        ? `${t('campaign.ussdTargetLabel', 'Tmcel USSD code')}: ${item.action_payload.ussd_code}`
        : '',
    ].filter(Boolean).join('\n\n');

    Alert.alert(
      t('campaign.confirmUssdTitle', 'Continue in the Tmcel phone menu?'),
      confirmationBody,
      [
        { text: t('common.cancel', 'Cancel'), style: 'cancel' },
        { text: t('campaign.continueToUssd', 'Continue to phone menu'), onPress: () => { void continueToPhoneMenu(); } },
      ],
    );
  }, [createAttempt, screen, t, updateAttempt]);

  return confirm;
};
