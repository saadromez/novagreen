import React, { useMemo, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { AlertTriangle, Camera, RefreshCw, Trash2, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { findDuplicateInvestor, type DocType, type Investor } from '@novagreen/shared';
import { supabaseMobile } from '../supabase';
import { uploadMobileVaultFile } from '../vaultStorage';
import { sendMobileDirectEmail, sendMobileDirectSms } from '../mobileNotifications';
import { NGZ_THEME } from '../theme';

interface InvestorWizardModalProps {
  visible: boolean;
  onClose: () => void;
  userId: string;
  userName?: string;
  userRole?: string;
  branchId: string | null | undefined;
  sessionToken: string | null;
  maxWidth: number;
  investors?: Investor[];
  onSelectExistingInvestor?: (investor: Investor) => void;
  onCreated: () => Promise<void>;
}

const MOBILE_KYC_KINDS: Array<{ key: string; label: string; docType: DocType; prefix?: string }> = [
  { key: 'nic_front', label: 'NIC Front', docType: 'nic_front' },
  { key: 'nic_back', label: 'NIC Back', docType: 'nic_back' },
  { key: 'driving_license', label: 'Driving License', docType: 'other', prefix: '[DRIVING_LICENSE] ' },
  { key: 'passport', label: 'Passport', docType: 'passport' },
  { key: 'investor_photo', label: 'Investor Photo', docType: 'photo' },
  { key: 'signature', label: 'Signature', docType: 'other', prefix: '[SIGNATURE] ' },
];

export function InvestorWizardModal({
  visible,
  onClose,
  userId,
  userName,
  userRole,
  branchId,
  sessionToken,
  maxWidth,
  investors = [],
  onSelectExistingInvestor,
  onCreated,
}: InvestorWizardModalProps) {
  const { width: winWidth } = useWindowDimensions();
  const isPhone = winWidth < 580;
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);

  // Step 1: Bio-Data
  const [fullName, setFullName] = useState('');
  const [nic, setNic] = useState('');
  const [dob, setDob] = useState('');
  const [occupation, setOccupation] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');

  // Step 2: Nominee & Bank
  const [nomineeName, setNomineeName] = useState('');
  const [nomineeNic, setNomineeNic] = useState('');
  const [nomineeRel, setNomineeRel] = useState('');
  const [nomineePhone, setNomineePhone] = useState('');
  const [bankHolder, setBankHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');

  // Step 3: Multi-Document KYC Upload
  const [selectedDocKind, setSelectedDocKind] = useState(MOBILE_KYC_KINDS[0]);
  const [kycFiles, setKycFiles] = useState<
    Array<{ uri: string; name: string; label: string; docType: DocType; prefix?: string }>
  >([]);

  const duplicateMatch = useMemo(
    () => findDuplicateInvestor(investors, { fullName, nicOrPassport: nic }),
    [investors, fullName, nic]
  );

  const resetAndClose = () => {
    setStep(1);
    setFullName('');
    setNic('');
    setDob('');
    setOccupation('');
    setPhone('');
    setEmail('');
    setAddress('');
    setNomineeName('');
    setNomineeNic('');
    setNomineeRel('');
    setNomineePhone('');
    setBankHolder('');
    setBankName('');
    setBankBranch('');
    setBankAccountNo('');
    setSelectedDocKind(MOBILE_KYC_KINDS[0]);
    setKycFiles([]);
    onClose();
  };

  const pickKyc = async (camera: boolean, replaceIndex?: number) => {
    const perm = camera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Allow Camera or Gallery access to upload KYC.');
      return;
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.78 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.78 });
    if (!res.canceled && res.assets[0]) {
      const targetKind =
        replaceIndex !== undefined && kycFiles[replaceIndex]
          ? kycFiles[replaceIndex]
          : selectedDocKind;
      const extName = `${targetKind.docType}_${Date.now()}.jpg`;
      if (replaceIndex !== undefined) {
        setKycFiles((prev) =>
          prev.map((item, idx) =>
            idx === replaceIndex ? { ...item, uri: res.assets[0].uri, name: extName } : item
          )
        );
      } else {
        setKycFiles((prev) => [
          ...prev,
          {
            uri: res.assets[0].uri,
            name: extName,
            label: selectedDocKind.label,
            docType: selectedDocKind.docType,
            prefix: selectedDocKind.prefix,
          },
        ]);
      }
    }
  };

  const promptRedoKyc = (idx: number, label: string) => {
    Alert.alert(`Re-do ${label}`, 'Choose how to capture a new replacement photo:', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Gallery', onPress: () => void pickKyc(false, idx) },
      { text: 'Camera', onPress: () => void pickKyc(true, idx) },
    ]);
  };

  const handleSaveInvestor = async () => {
    if (!fullName.trim() || !nic.trim() || !phone.trim() || !address.trim()) {
      Alert.alert('Required Details', 'Full Name, NIC/Passport, Phone, and Address are required.');
      return;
    }
    if (duplicateMatch) {
      Alert.alert('Duplicate Investor Blocked', duplicateMatch.message);
      return;
    }
    setBusy(true);
    try {
      const { data: existingRows } = await supabaseMobile
        .from('investors')
        .select('id, investor_code, full_name, nic_or_passport, phone, residential_address');
      const liveDup = findDuplicateInvestor((existingRows as Investor[]) || investors, {
        fullName,
        nicOrPassport: nic,
      });
      if (liveDup) {
        throw new Error(liveDup.message);
      }

      const code = `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const { data: created, error } = await supabaseMobile
        .from('investors')
        .insert({
          investor_code: code,
          full_name: fullName.trim(),
          nic_or_passport: nic.trim(),
          dob: dob.trim() || null,
          occupation: occupation.trim() || null,
          phone: phone.trim(),
          email: email.trim() || null,
          residential_address: address.trim(),
          nominee_name: nomineeName.trim() || null,
          nominee_nic: nomineeNic.trim() || null,
          nominee_relationship: nomineeRel.trim() || null,
          nominee_phone: nomineePhone.trim() || null,
          bank_name: bankName.trim() || null,
          bank_branch: bankBranch.trim() || null,
          bank_account_no: bankAccountNo.trim() || null,
          bank_account_holder: bankHolder.trim() || fullName.trim(),
          assigned_bdo_id: userId,
          branch_id: branchId || null,
          created_by: userId,
        })
        .select()
        .single();

      if (error || !created) throw new Error(error?.message || 'Unable to register investor');

      if (kycFiles.length > 0 && sessionToken) {
        const savedNames = kycFiles.map((d) => d.label);
        await Promise.all(
          kycFiles.map(async (docItem) => {
            const up = await uploadMobileVaultFile({
              uri: docItem.uri,
              name: docItem.name,
              mimeType: 'image/jpeg',
              category: 'kyc',
              entityId: created.id,
              docType: docItem.docType,
              sessionToken,
            });
            const storedName = `${docItem.prefix || ''}${up.originalName}`;
            const { error: docErr } = await supabaseMobile.from('investor_documents').insert({
              investor_id: created.id,
              doc_type: docItem.docType,
              file_name: storedName,
              b2_file_id: up.fileId,
              b2_file_name: up.fileName,
              b2_bucket: up.bucketName,
              mime_type: up.mimeType,
              file_size: up.contentLength,
              uploaded_by: userId,
            });
            if (docErr) {
              throw new Error(`Document save failed (${docItem.label}): ${docErr.message}`);
            }
          })
        );
        void sendMobileDirectEmail({
          sessionToken,
          eventType: 'document_uploaded',
          title: `New Investor KYC Documents (${savedNames.join(', ')})`,
          submittedByName: userName || 'Field Officer',
          submittedByRole: userRole || 'mobile',
          referenceNo: code,
          investorOrVendor: fullName.trim(),
          documentName: `${savedNames.length} KYC file(s)`,
          notes: 'Submitted via Android Investor Registration Wizard',
        });
      }

      if (phone.trim()) {
        void sendMobileDirectSms({
          sessionToken,
          triggerEvent: 'client_created',
          templateId: 'client_welcome',
          recipients: [{ phone: phone.trim(), name: fullName.trim() }],
          vars: { fullName: fullName.trim(), investorCode: code },
          triggeredBy: userName || 'Field Officer',
          actorId: userId,
          actorRole: userRole || 'mobile',
          entityId: created.id,
          isAutoTrigger: true,
        });
      }

      await onCreated();
      Alert.alert('Investor Registered', `${fullName.trim()} (${code}) saved successfully.`);
      resetAndClose();
    } catch (err: unknown) {
      Alert.alert('Registration Failed', err instanceof Error ? err.message : 'Unable to save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,74,31,0.55)', justifyContent: 'center', alignItems: 'center', padding: isPhone ? 8 : 14 }}>
        <View style={{ width: '100%', maxWidth, maxHeight: isPhone ? '95%' : '92%', backgroundColor: NGZ_THEME.card, borderRadius: isPhone ? 18 : 24, overflow: 'hidden', borderWidth: 1, borderColor: NGZ_THEME.border }}>
          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: isPhone ? 14 : 18, paddingVertical: isPhone ? 12 : 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 }}>
                STEP {step} OF 3 • ADD INVESTOR (නව ආයෝජකයෙකු ලියාපදිංචි කිරීම)
              </Text>
              <Text style={{ color: '#FFFFFF', fontSize: isPhone ? 14 : 15.5, fontWeight: '800', marginTop: 2 }} numberOfLines={2}>
                {step === 1
                  ? 'Personal & Contact Details (පුද්ගලික සහ සම්බන්ධතා විස්තර)'
                  : step === 2
                    ? 'Nominee & Bank Account (නම්කළ අය සහ බැංකු ගිණුම් විස්තර)'
                    : 'KYC Photo & Confirmation (හැඳුනුම්පත් ඡායාරූප සහ තහවුරු කිරීම)'}
              </Text>
            </View>
            <TouchableOpacity onPress={resetAndClose} style={{ padding: 4 }}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* Step Indicator Bar */}
          <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: isPhone ? 14 : 18, paddingTop: 10 }}>
            {[1, 2, 3].map((s) => (
              <View
                key={s}
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 99,
                  backgroundColor: step >= s ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                }}
              />
            ))}
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 11 }} keyboardShouldPersistTaps="handled">
            {step === 1 && (
              <>
                <TextInput placeholder="Full Legal Name * (සම්පූර්ණ නම)" placeholderTextColor={NGZ_THEME.subtle} value={fullName} onChangeText={setFullName} style={inputStyle} />
                <TextInput placeholder="NIC / Passport No * (හැඳුනුම්පත් අංකය)" placeholderTextColor={NGZ_THEME.subtle} value={nic} onChangeText={setNic} style={inputStyle} />
                {duplicateMatch && (
                  <View style={{ backgroundColor: NGZ_THEME.roseBg, borderWidth: 1, borderColor: '#FCA5A5', borderRadius: 14, padding: 12, gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={15} color={NGZ_THEME.roseInk} />
                      <Text style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.roseInk, flex: 1 }}>
                        Existing Investor Found — Duplicate Blocked
                      </Text>
                    </View>
                    <Text style={{ fontSize: 11.5, color: NGZ_THEME.roseInk, lineHeight: 16 }}>
                      {duplicateMatch.message}
                    </Text>
                    {onSelectExistingInvestor && (
                      <TouchableOpacity
                        onPress={() => {
                          const target = duplicateMatch.investor;
                          resetAndClose();
                          onSelectExistingInvestor(target);
                        }}
                        style={{ backgroundColor: NGZ_THEME.forest, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, alignSelf: 'flex-start' }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                          Open Existing Profile ({duplicateMatch.investor.full_name}) →
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                <TextInput placeholder="Mobile Phone * (දුරකථන අංකය - e.g. 0771234567)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="phone-pad" value={phone} onChangeText={setPhone} style={inputStyle} />
                <TextInput placeholder="Date of Birth (උපන් දිනය - YYYY-MM-DD)" placeholderTextColor={NGZ_THEME.subtle} value={dob} onChangeText={setDob} style={inputStyle} />
                <TextInput placeholder="Occupation (රැකියාව / ව්‍යාපාරය)" placeholderTextColor={NGZ_THEME.subtle} value={occupation} onChangeText={setOccupation} style={inputStyle} />
                <TextInput placeholder="Email Address (විද්‍යුත් තැපෑල - Optional)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="email-address" value={email} onChangeText={setEmail} style={inputStyle} />
                <TextInput placeholder="Residential Address * (ස්ථිර පදිංචි ලිපිනය)" placeholderTextColor={NGZ_THEME.subtle} value={address} onChangeText={setAddress} multiline style={[inputStyle, { minHeight: 68 }]} />
              </>
            )}

            {step === 2 && (
              <>
                <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest }}>02. NOMINEE DETAILS (නම්කළ අයගේ විස්තර)</Text>
                <TextInput placeholder="Nominee Full Name (සම්පූර්ණ නම)" placeholderTextColor={NGZ_THEME.subtle} value={nomineeName} onChangeText={setNomineeName} style={inputStyle} />
                <TextInput placeholder="Nominee NIC / DOB (හැඳුනුම්පත් අංකය)" placeholderTextColor={NGZ_THEME.subtle} value={nomineeNic} onChangeText={setNomineeNic} style={inputStyle} />
                <TextInput placeholder="Relationship (ඥාතිත්වය - e.g. Spouse)" placeholderTextColor={NGZ_THEME.subtle} value={nomineeRel} onChangeText={setNomineeRel} style={inputStyle} />
                <TextInput placeholder="Nominee Phone (දුරකථන අංකය)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="phone-pad" value={nomineePhone} onChangeText={setNomineePhone} style={inputStyle} />
                <Text style={{ fontSize: 11, fontWeight: '800', color: NGZ_THEME.forest, marginTop: 4 }}>04. BANK DETAILS (බැංකු ගිණුම් විස්තර)</Text>
                <TextInput placeholder="Account Holder Name (ගිණුම් හිමියාගේ නම)" placeholderTextColor={NGZ_THEME.subtle} value={bankHolder} onChangeText={setBankHolder} style={inputStyle} />
                <TextInput placeholder="Bank Name (බැංකුවේ නම)" placeholderTextColor={NGZ_THEME.subtle} value={bankName} onChangeText={setBankName} style={inputStyle} />
                <TextInput placeholder="Bank Branch (බැංකු ශාඛාව)" placeholderTextColor={NGZ_THEME.subtle} value={bankBranch} onChangeText={setBankBranch} style={inputStyle} />
                <TextInput placeholder="Bank Account Number (ගිණුම් අංකය)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={bankAccountNo} onChangeText={setBankAccountNo} style={inputStyle} />
              </>
            )}

            {step === 3 && (
              <>
                <View style={{ backgroundColor: NGZ_THEME.cream, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 4 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>INVESTOR SUMMARY</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: NGZ_THEME.ink }}>{fullName}</Text>
                  <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>NIC: {nic} • {phone}</Text>
                  <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>{address}</Text>
                  {bankName ? <Text style={{ fontSize: 11.5, color: NGZ_THEME.forest, fontWeight: '700', marginTop: 4 }}>Bank: {bankName} ({bankAccountNo || 'No Acc'})</Text> : null}
                </View>

                <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>SELECT KYC DOCUMENT TYPE</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {MOBILE_KYC_KINDS.map((kind) => {
                    const active = selectedDocKind.key === kind.key;
                    return (
                      <TouchableOpacity
                        key={kind.key}
                        onPress={() => setSelectedDocKind(kind)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 10,
                          backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                          borderWidth: 1,
                          borderColor: active ? NGZ_THEME.forest : NGZ_THEME.border,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                          {kind.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity onPress={() => void pickKyc(true)} style={[btnLimeStyle, { flex: 1, flexDirection: 'row', gap: 6 }]}>
                    <Camera size={16} color={NGZ_THEME.forest} />
                    <Text style={{ color: NGZ_THEME.forest, fontWeight: '800', fontSize: 12 }}>Camera ({selectedDocKind.label})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => void pickKyc(false)} style={[btnCreamStyle, { flex: 1 }]}>
                    <Text style={{ color: NGZ_THEME.ink, fontWeight: '700', fontSize: 12 }}>Gallery</Text>
                  </TouchableOpacity>
                </View>

                {kycFiles.length > 0 && (
                  <View style={{ gap: 6 }}>
                    {kycFiles.map((item, idx) => (
                      <View
                        key={`${item.name}-${idx}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: NGZ_THEME.limeSoft,
                          padding: 9,
                          borderRadius: 12,
                          gap: 8,
                        }}
                      >
                        <Image
                          source={{ uri: item.uri }}
                          style={{ width: 38, height: 38, borderRadius: 8, backgroundColor: '#FFFFFF' }}
                          resizeMode="cover"
                        />
                        <View style={{ flex: 1 }}>
                          <Text numberOfLines={1} style={{ fontSize: 12, fontWeight: '800', color: NGZ_THEME.forest }}>
                            {item.label}
                          </Text>
                          <Text numberOfLines={1} style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
                            {item.name}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => promptRedoKyc(idx, item.label)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 3,
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: NGZ_THEME.border,
                            paddingHorizontal: 8,
                            paddingVertical: 5,
                            borderRadius: 8,
                          }}
                        >
                          <RefreshCw size={12} color={NGZ_THEME.forest} />
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>Re-do</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setKycFiles((prev) => prev.filter((_, i) => i !== idx))}
                          style={{ padding: 4 }}
                        >
                          <Trash2 size={15} color={NGZ_THEME.roseInk} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}
              </>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              {step > 1 && (
                <TouchableOpacity onPress={() => setStep((s) => (s - 1) as 1 | 2)} style={[btnCreamStyle, { flex: 1 }]}>
                  <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>← Back</Text>
                </TouchableOpacity>
              )}
              {step < 3 ? (
                <TouchableOpacity
                  onPress={() => {
                    if (step === 1 && (!fullName.trim() || !nic.trim() || !phone.trim() || !address.trim())) {
                      Alert.alert('Missing Fields', 'Please complete Name, NIC, Phone, and Address first.');
                      return;
                    }
                    if (step === 1 && duplicateMatch) {
                      Alert.alert('Duplicate Investor Blocked', duplicateMatch.message);
                      return;
                    }
                    setStep((s) => (s + 1) as 2 | 3);
                  }}
                  style={[btnForestStyle, { flex: 1.5 }]}
                >
                  <Text style={{ fontWeight: '800', color: NGZ_THEME.lime }}>Continue Step →</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity disabled={busy} onPress={() => void handleSaveInvestor()} style={[btnForestStyle, { flex: 1.5, opacity: busy ? 0.65 : 1 }]}>
                  <Text style={{ fontWeight: '800', color: NGZ_THEME.lime }}>
                    {busy ? 'Registering...' : 'Complete & Register'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const inputStyle = {
  backgroundColor: NGZ_THEME.cream,
  borderWidth: 1,
  borderColor: NGZ_THEME.border,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 13.5,
  color: NGZ_THEME.ink,
};

const btnForestStyle = {
  backgroundColor: NGZ_THEME.forest,
  borderRadius: 14,
  paddingVertical: 13,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};

const btnLimeStyle = {
  backgroundColor: NGZ_THEME.lime,
  borderRadius: 14,
  paddingVertical: 12,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};

const btnCreamStyle = {
  backgroundColor: NGZ_THEME.creamAlt,
  borderRadius: 14,
  paddingVertical: 12,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};
