import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AlertTriangle, Camera, CheckCircle2, Search, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  calculateProposalPreview,
  findDuplicateInvestor,
  formatLKR,
  matchesInvestorQuery,
  type Branch,
  type DocType,
  type InvestmentPlan,
  type Investor,
  type PayoutFrequency,
  type Proposal,
  type Region,
  type UserProfile,
} from '@novagreen/shared';
import { API_BASE_URL, supabaseMobile } from '../supabase';
import { uploadMobileVaultFile } from '../vaultStorage';
import { NGZ_THEME } from '../theme';

interface ProposalWizardModalProps {
  visible: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  investors: Investor[];
  plans: InvestmentPlan[];
  proposals?: Proposal[];
  agreementMap?: Record<string, string>;
  branches?: Branch[];
  regions?: Region[];
  initialInvestorId?: string | null;
  sessionToken: string | null;
  maxWidth: number;
  onSubmitted: () => Promise<void>;
}

export function ProposalWizardModal({
  visible,
  onClose,
  currentUser,
  investors,
  plans,
  proposals = [],
  agreementMap = {},
  branches = [],
  regions = [],
  initialInvestorId = null,
  sessionToken,
  maxWidth,
  onSubmitted,
}: ProposalWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);

  // Step 1: Investor search / selection / inline creation
  const [investorMode, setInvestorMode] = useState<'existing' | 'new'>(investors.length > 0 ? 'existing' : 'new');
  const [investorSearch, setInvestorSearch] = useState('');
  const [selectedInvestorId, setSelectedInvestorId] = useState<string>(initialInvestorId || investors[0]?.id || '');
  const [newInvName, setNewInvName] = useState('');
  const [newInvNic, setNewInvNic] = useState('');
  const [newInvPhone, setNewInvPhone] = useState('');
  const [newInvAddress, setNewInvAddress] = useState('');

  // Step 2: Plan & Investment Terms
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[0]?.id || '');
  const [principal, setPrincipal] = useState('300000');
  const [rate, setRate] = useState(String(plans[0]?.annual_interest_rate || 30));
  const [tenure, setTenure] = useState(String(plans[0]?.default_tenure_months || 12));
  const [frequency, setFrequency] = useState<PayoutFrequency>('monthly');

  // Step 3: KYC Upload & Submit
  const [kycUri, setKycUri] = useState<{ uri: string; docType: DocType; name: string } | null>(null);

  useEffect(() => {
    if (visible) {
      if (initialInvestorId) {
        setInvestorMode('existing');
        setSelectedInvestorId(initialInvestorId);
      } else if (!selectedInvestorId && investors.length > 0) {
        setSelectedInvestorId(investors[0].id);
      }
      if (!selectedPlanId && plans.length > 0) {
        setSelectedPlanId(plans[0].id);
        setRate(String(plans[0].annual_interest_rate));
        setTenure(String(plans[0].default_tenure_months));
      }
    }
  }, [visible, initialInvestorId, investors, plans, selectedInvestorId, selectedPlanId]);

  const filteredExistingInvestors = useMemo(() => {
    const q = investorSearch.trim();
    if (!q) return investors.slice(0, 60);
    return investors
      .filter((inv) => matchesInvestorQuery(inv, q, { proposals, agreementMap }))
      .slice(0, 60);
  }, [investors, investorSearch, proposals, agreementMap]);

  const duplicateMatch = useMemo(
    () => findDuplicateInvestor(investors, { fullName: newInvName, nicOrPassport: newInvNic }),
    [investors, newInvName, newInvNic]
  );

  const preview = useMemo(() => {
    const pl = plans.find((p) => p.id === selectedPlanId);
    return calculateProposalPreview({
      principalAmount: Number(principal || 0),
      annualInterestRate: Number(rate || 0),
      tenureMonths: Number(tenure || 12),
      payoutFrequency: frequency,
      bdoPct: pl?.bdo_commission_pct ?? 9.0,
      bmPct: pl?.bm_commission_pct ?? 3.5,
      rmPct: pl?.rm_commission_pct ?? 1.5,
      zmPct: pl?.zm_commission_pct ?? 1.0,
    });
  }, [principal, rate, tenure, frequency, plans, selectedPlanId]);

  const resetAndClose = () => {
    setStep(1);
    setInvestorSearch('');
    setNewInvName('');
    setNewInvNic('');
    setNewInvPhone('');
    setNewInvAddress('');
    setKycUri(null);
    onClose();
  };

  const captureKycPhoto = async (useCamera: boolean) => {
    const perm = useCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Camera or Gallery permission is required for KYC.');
      return;
    }
    const result = useCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.75 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.75 });
    if (!result.canceled && result.assets[0]) {
      setKycUri({ uri: result.assets[0].uri, docType: 'nic_front', name: `kyc_${Date.now()}.jpg` });
    }
  };

  const handleSubmit = async () => {
    setBusy(true);
    try {
      const propNo = `PROP-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const start = new Date();
      const mat = new Date();
      mat.setMonth(mat.getMonth() + Number(tenure || 12));

      let targetInvId = investorMode === 'existing' ? selectedInvestorId : '';
      let targetInvName = newInvName.trim();
      let targetInvPhone = newInvPhone.trim();

      if (!targetInvId) {
        if (!newInvName.trim() || !newInvNic.trim() || !newInvPhone.trim()) {
          throw new Error('Investor Name, NIC/Passport, and Phone are required.');
        }
        if (duplicateMatch) {
          throw new Error(duplicateMatch.message);
        }
        const { data: existingRows } = await supabaseMobile
          .from('investors')
          .select('id, investor_code, full_name, nic_or_passport, phone, residential_address');
        const liveDup = findDuplicateInvestor((existingRows as Investor[]) || investors, {
          fullName: newInvName,
          nicOrPassport: newInvNic,
        });
        if (liveDup) {
          throw new Error(liveDup.message);
        }

        const invCode = `INV-${Date.now().toString().slice(-5)}`;
        const { data: invRow, error: invErr } = await supabaseMobile
          .from('investors')
          .insert({
            investor_code: invCode,
            full_name: targetInvName,
            nic_or_passport: newInvNic.trim(),
            phone: targetInvPhone,
            residential_address: newInvAddress.trim() || 'Balangoda, Sri Lanka',
            assigned_bdo_id: currentUser.id,
            branch_id: currentUser.branch_id || null,
            created_by: currentUser.id,
          })
          .select()
          .single();
        if (invErr || !invRow) throw new Error(invErr?.message || 'Investor creation failed');
        targetInvId = invRow.id;

        if (sessionToken && targetInvPhone) {
          fetch(`${API_BASE_URL}/api/sms/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
            body: JSON.stringify({
              triggerEvent: 'client_created',
              templateId: 'client_welcome',
              recipients: [{ phone: targetInvPhone, name: targetInvName }],
              vars: { fullName: targetInvName, investorCode: invCode },
              entityId: invRow.id,
              isAutoTrigger: true,
            }),
          }).catch(() => {});
        }
      } else {
        const existingInv = investors.find((i) => i.id === targetInvId);
        targetInvName = existingInv?.full_name || 'Valued Investor';
        targetInvPhone = existingInv?.phone || '';
      }

      const pl = plans.find((p) => p.id === selectedPlanId);
      const submitterBranch = branches.find((b) => b.id === currentUser.branch_id);
      const resolvedRegionId = currentUser.region_id || submitterBranch?.region_id || null;
      const submitterRegion = regions.find((r) => r.id === resolvedRegionId);
      const resolvedZoneId = currentUser.zone_id || submitterRegion?.zone_id || null;

      const { data: propRow, error: propErr } = await supabaseMobile
        .from('proposals')
        .insert({
          proposal_no: propNo,
          investor_id: targetInvId,
          plan_id: pl?.id || null,
          submitted_by: currentUser.id,
          bdo_id: currentUser.id,
          branch_id: currentUser.branch_id || null,
          region_id: resolvedRegionId,
          zone_id: resolvedZoneId,
          principal_amount: Number(principal),
          annual_interest_rate: Number(rate),
          tenure_months: Number(tenure),
          payout_frequency: frequency,
          start_date: start.toISOString().slice(0, 10),
          maturity_date: mat.toISOString().slice(0, 10),
          approval_mode: 'direct_to_admin',
          status: 'pending_admin',
          bdo_commission_pct: pl?.bdo_commission_pct ?? 9.0,
          bm_commission_pct: pl?.bm_commission_pct ?? 3.5,
          rm_commission_pct: pl?.rm_commission_pct ?? 1.5,
          zm_commission_pct: pl?.zm_commission_pct ?? 1.0,
        })
        .select()
        .single();

      if (propErr || !propRow) throw new Error(propErr?.message || 'Proposal submission error');

      if (sessionToken && targetInvPhone) {
        fetch(`${API_BASE_URL}/api/sms/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify({
            triggerEvent: 'investment_created',
            templateId: 'investment_receipt',
            recipients: [{ phone: targetInvPhone, name: targetInvName }],
            vars: {
              fullName: targetInvName,
              amount: Number(principal),
              planName: pl?.name || 'Short term crop cultivation',
              proposalNo: propNo,
            },
            entityId: propRow.id,
            isAutoTrigger: true,
          }),
        }).catch(() => {});
      }

      if (kycUri && sessionToken) {
        const upJson = await uploadMobileVaultFile({
          uri: kycUri.uri,
          name: kycUri.name,
          mimeType: 'image/jpeg',
          category: 'kyc',
          entityId: targetInvId,
          docType: kycUri.docType,
          sessionToken,
        });
        await supabaseMobile.from('investor_documents').insert({
          investor_id: targetInvId,
          proposal_id: propRow.id,
          doc_type: kycUri.docType,
          file_name: upJson.originalName,
          b2_file_id: upJson.fileId,
          b2_file_name: upJson.fileName,
          b2_bucket: upJson.bucketName,
          mime_type: upJson.mimeType,
          file_size: upJson.contentLength,
          uploaded_by: currentUser.id,
        });
      }

      if (sessionToken) {
        fetch(`${API_BASE_URL}/api/notifications/approval-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify({
            eventType: 'proposal_submitted',
            title: `Mobile Proposal ${propNo}`,
            referenceNo: propNo,
            investorOrVendor: targetInvName,
            amount: Number(principal),
            documentName: kycUri ? `${kycUri.docType}: ${kycUri.name}` : undefined,
            notes: `Submitted via Android App (${pl?.name || 'Custom Plan'})`,
          }),
        }).catch(() => {});
      }

      await onSubmitted();
      Alert.alert('Submitted to Admin', `Proposal ${propNo} routed to Admin & notification email dispatched.`);
      resetAndClose();
    } catch (err: unknown) {
      Alert.alert('Submission Failed', err instanceof Error ? err.message : 'Unable to submit proposal');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,74,31,0.55)', justifyContent: 'center', alignItems: 'center', padding: 14 }}>
        <View style={{ width: '100%', maxWidth, maxHeight: '92%', backgroundColor: NGZ_THEME.card, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: NGZ_THEME.border }}>
          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800', letterSpacing: 1 }}>
                STEP {step} OF 3 • NEW INVESTMENT PROPOSAL
              </Text>
              <Text style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: '800', marginTop: 2 }}>
                {step === 1 ? 'Select or Register Investor' : step === 2 ? 'Plan, Principal & Returns' : 'Attach KYC & Submit to Admin'}
              </Text>
            </View>
            <TouchableOpacity onPress={resetAndClose}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 18, paddingTop: 12 }}>
            {[1, 2, 3].map((s) => (
              <View key={s} style={{ flex: 1, height: 5, borderRadius: 99, backgroundColor: step >= s ? NGZ_THEME.forest : NGZ_THEME.creamAlt }} />
            ))}
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 11 }} keyboardShouldPersistTaps="handled">
            {step === 1 && (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['existing', 'new'] as const).map((m) => (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setInvestorMode(m)}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 12,
                        alignItems: 'center',
                        backgroundColor: investorMode === m ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '800', color: investorMode === m ? NGZ_THEME.lime : NGZ_THEME.muted }}>
                        {m === 'new' ? '+ New Investor' : `Search Existing (${investors.length})`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {investorMode === 'existing' ? (
                  <View style={{ gap: 8 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: NGZ_THEME.cream,
                        borderWidth: 1,
                        borderColor: NGZ_THEME.border,
                        borderRadius: 14,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <Search size={15} color={NGZ_THEME.muted} />
                      <TextInput
                        placeholder="Search by Name, NIC, Phone, Code or Agreement..."
                        placeholderTextColor={NGZ_THEME.subtle}
                        value={investorSearch}
                        onChangeText={setInvestorSearch}
                        style={{ flex: 1, fontSize: 13, color: NGZ_THEME.ink, paddingVertical: 2 }}
                      />
                      {investorSearch.length > 0 && (
                        <TouchableOpacity onPress={() => setInvestorSearch('')}>
                          <X size={15} color={NGZ_THEME.muted} />
                        </TouchableOpacity>
                      )}
                    </View>

                    <ScrollView style={{ maxHeight: 225 }} nestedScrollEnabled>
                      <View style={{ gap: 6 }}>
                        {filteredExistingInvestors.map((inv) => {
                          const sel = selectedInvestorId === inv.id;
                          const invPlanCount = proposals.filter((p) => p.investor_id === inv.id).length;
                          return (
                            <TouchableOpacity
                              key={inv.id}
                              onPress={() => setSelectedInvestorId(inv.id)}
                              style={{
                                padding: 11,
                                borderRadius: 12,
                                borderWidth: sel ? 1.5 : 1,
                                borderColor: sel ? NGZ_THEME.forest : NGZ_THEME.border,
                                backgroundColor: sel ? NGZ_THEME.limeSoft : NGZ_THEME.cream,
                              }}
                            >
                              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                <Text style={{ fontWeight: '800', fontSize: 13, color: NGZ_THEME.ink, flex: 1 }} numberOfLines={1}>
                                  {inv.full_name}
                                </Text>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest, backgroundColor: NGZ_THEME.creamAlt, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 }}>
                                  {invPlanCount} Plan{invPlanCount === 1 ? '' : 's'}
                                </Text>
                              </View>
                              <Text style={{ fontSize: 11, color: NGZ_THEME.muted, marginTop: 2 }}>
                                {inv.investor_code} • NIC: {inv.nic_or_passport} • {inv.phone}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                        {filteredExistingInvestors.length === 0 && (
                          <View style={{ padding: 14, alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>
                              No matching investor found for "{investorSearch}".
                            </Text>
                            <TouchableOpacity
                              onPress={() => setInvestorMode('new')}
                              style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 }}
                            >
                              <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                                + Register New Investor
                              </Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    </ScrollView>
                  </View>
                ) : (
                  <>
                    <TextInput placeholder="Investor Full Name *" placeholderTextColor={NGZ_THEME.subtle} value={newInvName} onChangeText={setNewInvName} style={inpStyle} />
                    <TextInput placeholder="NIC / Passport No *" placeholderTextColor={NGZ_THEME.subtle} value={newInvNic} onChangeText={setNewInvNic} style={inpStyle} />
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
                        <TouchableOpacity
                          onPress={() => {
                            setInvestorMode('existing');
                            setSelectedInvestorId(duplicateMatch.investor.id);
                            setInvestorSearch(duplicateMatch.investor.nic_or_passport);
                          }}
                          style={{ backgroundColor: NGZ_THEME.forest, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, alignSelf: 'flex-start' }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                            Select Existing: {duplicateMatch.investor.full_name} →
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    <TextInput placeholder="Mobile Phone *" placeholderTextColor={NGZ_THEME.subtle} keyboardType="phone-pad" value={newInvPhone} onChangeText={setNewInvPhone} style={inpStyle} />
                    <TextInput placeholder="Residential Address *" placeholderTextColor={NGZ_THEME.subtle} value={newInvAddress} onChangeText={setNewInvAddress} style={inpStyle} />
                  </>
                )}
              </>
            )}

            {step === 2 && (
              <>
                {plans.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {plans.map((pl) => {
                      const active = selectedPlanId === pl.id;
                      return (
                        <TouchableOpacity
                          key={pl.id}
                          onPress={() => {
                            setSelectedPlanId(pl.id);
                            setRate(String(pl.annual_interest_rate));
                            setTenure(String(pl.default_tenure_months));
                          }}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: 12,
                            backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: active ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                            {pl.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                <TextInput placeholder="Principal Amount (Rs.)" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={principal} onChangeText={setPrincipal} style={inpStyle} />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput placeholder="Rate %" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={rate} onChangeText={setRate} style={[inpStyle, { flex: 1 }]} />
                  <TextInput placeholder="Months" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={tenure} onChangeText={setTenure} style={[inpStyle, { flex: 1 }]} />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(['monthly', 'quarterly', 'at_maturity', 'mutual'] as PayoutFrequency[]).map((f) => (
                    <TouchableOpacity
                      key={f}
                      onPress={() => setFrequency(f)}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 10,
                        backgroundColor: frequency === f ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: frequency === f ? NGZ_THEME.lime : NGZ_THEME.muted, textTransform: 'capitalize' }}>
                        {f.replace('_', ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={{ backgroundColor: NGZ_THEME.forest, borderRadius: 16, padding: 14, gap: 4 }}>
                  <Text style={{ color: NGZ_THEME.lime, fontSize: 10, fontWeight: '800' }}>RETURN &amp; POOL PREVIEW</Text>
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    Total Interest: {formatLKR(preview.totalInterest)} • Comm: {formatLKR(preview.bdoCommission)}
                  </Text>
                  <Text style={{ color: NGZ_THEME.lime, fontSize: 13.5, fontWeight: '900' }}>
                    Net Pool Capital: {formatLKR(preview.netCapitalForPool)}
                  </Text>
                </View>
              </>
            )}

            {step === 3 && (
              <>
                <View style={{ backgroundColor: NGZ_THEME.cream, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: NGZ_THEME.border, gap: 4 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>READY FOR DIRECT ADMIN APPROVAL</Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: NGZ_THEME.ink }}>{formatLKR(Number(principal))}</Text>
                  <Text style={{ fontSize: 12, color: NGZ_THEME.muted }}>
                    {rate}% p.a. • {tenure} Months ({frequency.replace('_', ' ')})
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => void captureKycPhoto(true)}
                    style={{ flex: 1, flexDirection: 'row', gap: 6, backgroundColor: NGZ_THEME.lime, borderRadius: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Camera size={16} color={NGZ_THEME.forest} />
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: NGZ_THEME.forest }}>Camera KYC</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void captureKycPhoto(false)}
                    style={{ flex: 1, backgroundColor: NGZ_THEME.creamAlt, borderRadius: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: NGZ_THEME.ink }}>Gallery</Text>
                  </TouchableOpacity>
                </View>

                {kycUri && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: NGZ_THEME.limeSoft, padding: 10, borderRadius: 12 }}>
                    <CheckCircle2 size={16} color={NGZ_THEME.forest} />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: NGZ_THEME.forest }}>Attached: {kycUri.name}</Text>
                  </View>
                )}
              </>
            )}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              {step > 1 && (
                <TouchableOpacity onPress={() => setStep((s) => (s - 1) as 1 | 2)} style={{ flex: 1, backgroundColor: NGZ_THEME.creamAlt, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '700', color: NGZ_THEME.ink }}>← Back</Text>
                </TouchableOpacity>
              )}
              {step < 3 ? (
                <TouchableOpacity
                  onPress={() => {
                    if (step === 1 && investorMode === 'new') {
                      if (!newInvName.trim() || !newInvNic.trim() || !newInvPhone.trim()) {
                        Alert.alert('Missing Investor Info', 'Enter Name, NIC, and Phone or select an existing investor.');
                        return;
                      }
                      if (duplicateMatch) {
                        Alert.alert('Duplicate Investor Blocked', duplicateMatch.message);
                        return;
                      }
                    }
                    if (step === 1 && investorMode === 'existing' && !selectedInvestorId) {
                      Alert.alert('Select Investor', 'Choose an investor from the list.');
                      return;
                    }
                    setStep((s) => (s + 1) as 2 | 3);
                  }}
                  style={{ flex: 1.5, backgroundColor: NGZ_THEME.forest, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}
                >
                  <Text style={{ fontWeight: '800', color: NGZ_THEME.lime }}>Continue Step →</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity disabled={busy} onPress={() => void handleSubmit()} style={{ flex: 1.5, backgroundColor: NGZ_THEME.lime, borderRadius: 14, paddingVertical: 13, alignItems: 'center' }}>
                  <Text style={{ fontWeight: '800', color: NGZ_THEME.forest }}>
                    {busy ? 'Submitting...' : 'Submit Directly to Admin'}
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

const inpStyle = {
  backgroundColor: NGZ_THEME.cream,
  borderWidth: 1,
  borderColor: NGZ_THEME.border,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 13.5,
  color: NGZ_THEME.ink,
};
