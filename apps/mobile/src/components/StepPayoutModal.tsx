import React, { useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Camera, CheckCircle2, ImagePlus, Landmark, X } from 'lucide-react-native';
import { formatLKR, type Investor, type InvestorPayout } from '@novagreen/shared';
import { supabaseMobile } from '../supabase';
import { uploadMobileVaultFile } from '../vaultStorage';
import { sendMobileDirectSms } from '../mobileNotifications';
import { NGZ_THEME } from '../theme';

interface StepPayoutModalProps {
  payout: InvestorPayout | null;
  investor: Investor | undefined;
  userId: string;
  userName?: string;
  userRole?: string;
  sessionToken: string | null;
  maxWidth: number;
  defaultSendSms?: boolean;
  onClose: () => void;
  onSettled: () => Promise<void>;
}

export function StepPayoutModal({
  payout,
  investor,
  userId,
  userName,
  userRole,
  sessionToken,
  maxWidth,
  defaultSendSms = true,
  onClose,
  onSettled,
}: StepPayoutModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [bankRef, setBankRef] = useState('');
  const [slipPhoto, setSlipPhoto] = useState<{ uri: string; name: string } | null>(null);
  const [sendSms, setSendSms] = useState<boolean>(defaultSendSms);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (payout) {
      setSendSms(defaultSendSms);
    }
  }, [payout?.id, defaultSendSms]);

  if (!payout) return null;

  const snapSlip = async (fromCamera: boolean) => {
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Allow camera access to snap payment slip.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ quality: 0.7 });
      if (!res.canceled && res.assets[0]) {
        setSlipPhoto({ uri: res.assets[0].uri, name: `slip_${Date.now()}.jpg` });
      }
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Allow gallery access to select payment slip.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (!res.canceled && res.assets[0]) {
        setSlipPhoto({ uri: res.assets[0].uri, name: `slip_${Date.now()}.jpg` });
      }
    }
  };

  const handleConfirmPay = async () => {
    setBusy(true);
    try {
      const ref = bankRef.trim() || `SLIPS-${Date.now().toString().slice(-6)}`;

      if (slipPhoto && sessionToken) {
        const upJson = await uploadMobileVaultFile({
          uri: slipPhoto.uri,
          name: slipPhoto.name,
          mimeType: 'image/jpeg',
          category: 'payout',
          entityId: payout.investor_id,
          docType: 'receipt',
          sessionToken,
        });
        await supabaseMobile.from('investor_documents').insert({
          investor_id: payout.investor_id,
          proposal_id: payout.proposal_id,
          doc_type: 'other',
          file_name: `[PAYOUT_RECEIPT:${payout.id}] ${upJson.originalName}`,
          b2_file_id: upJson.fileId,
          b2_file_name: upJson.fileName,
          b2_bucket: upJson.bucketName,
          mime_type: upJson.mimeType,
          file_size: upJson.contentLength,
          uploaded_by: userId,
        });
      }

      const { error } = await supabaseMobile
        .from('investor_payouts')
        .update({
          status: 'paid',
          paid_at: new Date().toISOString(),
          paid_by: userId,
          bank_reference: ref,
        })
        .eq('id', payout.id);

      if (error) throw new Error(error.message);

      if (sendSms && investor?.phone) {
        void sendMobileDirectSms({
          sessionToken,
          triggerEvent: 'benefit_paid',
          templateId: 'customer_benefit',
          recipients: [{ phone: investor.phone, name: investor.full_name }],
          vars: {
            fullName: investor.full_name,
            amount: payout.amount,
            accountNo: investor.bank_account_no,
          },
          triggeredBy: userName || 'Accounts Officer',
          actorId: userId,
          actorRole: userRole || 'mobile',
          entityId: payout.id,
          isAutoTrigger: true,
        });
      }

      await onSettled();
      Alert.alert(
        'Payment Settled',
        `${formatLKR(payout.amount)} settled to ${investor?.full_name || 'Investor'}${sendSms ? ' & SMS sent.' : ' (SMS skipped).'}`
      );
      setStep(1);
      setBankRef('');
      setSlipPhoto(null);
      onClose();
    } catch (err: unknown) {
      Alert.alert('Settlement Failed', err instanceof Error ? err.message : 'Unable to settle payment');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={Boolean(payout)} animationType="fade" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,74,31,0.55)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth, backgroundColor: NGZ_THEME.card, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: NGZ_THEME.border }}>
          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800', letterSpacing: 1 }}>
                STEP {step} OF 2 • PAYMENT SETTLEMENT
              </Text>
              <Text style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: '800', marginTop: 2 }}>
                {step === 1 ? 'Verify Investor & Bank Account' : 'Enter Transfer Ref & Slip'}
              </Text>
            </View>
            <TouchableOpacity onPress={() => { setStep(1); setSlipPhoto(null); onClose(); }}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 12 }}>
            {step === 1 ? (
              <>
                <View style={{ backgroundColor: NGZ_THEME.cream, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 6 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.muted }}>INSTALLMENT #{payout.installment_no} • DUE {payout.due_date}</Text>
                  <Text style={{ fontSize: 22, fontWeight: '900', color: NGZ_THEME.forest }}>{formatLKR(payout.amount)}</Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: NGZ_THEME.ink }}>{investor?.full_name || 'Investor'}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    <Landmark size={14} color={NGZ_THEME.forest} />
                    <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>
                      {investor?.bank_name || 'No Bank'} ({investor?.bank_branch || '—'}) • Acc: {investor?.bank_account_no || 'Pending'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  onPress={() => setStep(2)}
                  style={{ backgroundColor: NGZ_THEME.forest, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
                >
                  <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 13.5 }}>
                    Details Verified → Enter Bank Ref
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={{ backgroundColor: NGZ_THEME.limeSoft, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={18} color={NGZ_THEME.forest} />
                  <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: NGZ_THEME.forest }}>
                    Paying {formatLKR(payout.amount)} to {investor?.full_name || 'Investor'} ({sendSms ? 'SMS will be sent' : 'No SMS'})
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setSendSms((v) => !v)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    backgroundColor: sendSms ? '#ECFDF5' : NGZ_THEME.cream,
                    borderWidth: 1,
                    borderColor: sendSms ? '#86EFAC' : NGZ_THEME.border,
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: '900', color: sendSms ? NGZ_THEME.forest : NGZ_THEME.muted }}>
                    {sendSms ? '☑' : '☐'}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: NGZ_THEME.ink }}>
                      Send SMS Receipt to Investor
                    </Text>
                    <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
                      Uncheck for historical/past settlements to skip SMS.
                    </Text>
                  </View>
                </TouchableOpacity>

                <TextInput
                  placeholder={`Bank Slip / CEFTS Ref (Optional, e.g. SLIPS-${new Date().getFullYear()}...)`}
                  placeholderTextColor={NGZ_THEME.subtle}
                  value={bankRef}
                  onChangeText={setBankRef}
                  style={{
                    backgroundColor: NGZ_THEME.cream,
                    borderWidth: 1,
                    borderColor: NGZ_THEME.border,
                    borderRadius: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontSize: 13.5,
                    color: NGZ_THEME.ink,
                  }}
                />

                <View style={{ backgroundColor: NGZ_THEME.cream, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 8 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>
                    ATTACH BANK SLIP / RECEIPT (OPTIONAL — SAVED ON SUBMIT AS WEBP)
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => void snapSlip(true)}
                      style={{ flex: 1, backgroundColor: NGZ_THEME.forest, borderRadius: 10, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                    >
                      <Camera size={14} color={NGZ_THEME.lime} />
                      <Text style={{ color: NGZ_THEME.lime, fontWeight: '800', fontSize: 11.5 }}>Snap Slip</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void snapSlip(false)}
                      style={{ flex: 1, backgroundColor: NGZ_THEME.card, borderRadius: 10, paddingVertical: 9, borderWidth: 1, borderColor: NGZ_THEME.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
                    >
                      <ImagePlus size={14} color={NGZ_THEME.forest} />
                      <Text style={{ color: NGZ_THEME.ink, fontWeight: '800', fontSize: 11.5 }}>Gallery</Text>
                    </TouchableOpacity>
                  </View>
                  {slipPhoto && (
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.emeraldInk }}>
                      ✓ Slip Attached: {slipPhoto.name}
                    </Text>
                  )}
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => setStep(1)}
                    style={{ flex: 1, backgroundColor: NGZ_THEME.creamAlt, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
                  >
                    <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>← Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={busy}
                    onPress={() => void handleConfirmPay()}
                    style={{ flex: 1.6, backgroundColor: NGZ_THEME.lime, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
                  >
                    <Text style={{ fontWeight: '800', color: NGZ_THEME.forest }}>
                      {busy ? 'Saving & Settling...' : 'Confirm & Mark Paid'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
