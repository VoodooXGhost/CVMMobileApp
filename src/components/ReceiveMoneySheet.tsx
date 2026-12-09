import React from 'react';
import { View, Text, Modal, TouchableOpacity, Share } from 'react-native';
import { X } from 'lucide-react-native';
import { AppButton } from './Primitives';
import { useResponsiveScale } from '../hooks/useResponsiveScale';
import { useI18n } from '../services/i18n';
import { Colors } from '../theme/tokens';

interface ReceiveMoneySheetProps {
  visible: boolean;
  onClose: () => void;
  msisdn: string;
}

export default function ReceiveMoneySheet({ visible, onClose, msisdn }: ReceiveMoneySheetProps) {
  const { t } = useI18n();
  const { ss } = useResponsiveScale();

  const handleShare = async () => {
    if (!msisdn.trim()) return;
    try {
      await Share.share({
        message: t('wallet.shareMsisdnMsg', 'My Tmcel eMola number is {msisdn}. Use it to send me money!').replace('{msisdn}', msisdn),
      });
    } catch (error) {
      console.warn('Share failed', error);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: Colors.surface, borderTopLeftRadius: ss(24), borderTopRightRadius: ss(24), padding: ss(24), alignItems: 'center' }}>
          <View style={{ width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: ss(24) }}>
            <Text style={{ fontSize: ss(20), fontWeight: '700', color: Colors.primary }}>
              {t('wallet.receiveMoney', 'Receive Money')}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={24} color={Colors.primary} />
            </TouchableOpacity>
          </View>

          <Text style={{ fontSize: ss(14), color: Colors.on_surface_variant, textAlign: 'center', marginBottom: ss(20) }}>
            {t('wallet.receiveInstructions', 'Share your Tmcel number so another eMola user can send you money.')}
          </Text>

          <View accessibilityRole="summary" className="mb-lg w-full items-center rounded-2xl border border-outline-variant bg-surface-container-lowest p-lg">
            <Text style={{ fontSize: ss(12), color: Colors.on_surface_variant, marginBottom: ss(6) }}>
              {t('wallet.tmcelNumber', 'Tmcel number')}
            </Text>
            <Text selectable style={{ fontSize: ss(24), fontWeight: '700', color: Colors.primary, textAlign: 'center' }}>
              {msisdn || t('wallet.numberUnavailable', 'Tmcel number unavailable')}
            </Text>
          </View>

          <View style={{ width: '100%' }}>
            <AppButton
              label={t('wallet.shareMsisdn', 'Share Details')}
              onPress={handleShare}
              disabled={!msisdn.trim()}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
