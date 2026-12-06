import React, { useState } from 'react';
import { Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Camera, CheckCircle2, X } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { formatLKR, type Branch, type ExpenseScope, type Project } from '@novagreen/shared';
import { supabaseMobile } from '../supabase';
import { uploadMobileVaultFile } from '../vaultStorage';
import { sendMobileDirectEmail } from '../mobileNotifications';
import { NGZ_THEME } from '../theme';

interface ProjectActionModalProps {
  project: Project | null;
  mode: 'allocate' | 'revenue' | 'expense';
  userId: string;
  canApproveExpense: boolean;
  maxWidth: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ProjectActionModal({
  project,
  mode,
  userId,
  canApproveExpense,
  maxWidth,
  onClose,
  onSaved,
}: ProjectActionModalProps) {
  const [amount, setAmount] = useState('250000');
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  if (!project) return null;

  const handleSave = async () => {
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert('Invalid Amount', 'Please enter an amount greater than 0.');
      return;
    }
    setBusy(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      if (mode === 'allocate') {
        const { error } = await supabaseMobile.from('project_allocations').insert({
          project_id: project.id,
          amount: val,
          notes: notes.trim() || 'Mobile capital allocation',
          allocation_date: today,
          allocated_by: userId,
        });
        if (error) throw new Error(error.message);
      } else if (mode === 'revenue') {
        const { error } = await supabaseMobile.from('project_revenues').insert({
          project_id: project.id,
          title: title.trim() || 'Harvest / Estate Sales',
          revenue_type: 'harvest',
          amount: val,
          reference_no: notes.trim() || null,
          received_date: today,
          recorded_by: userId,
        });
        if (error) throw new Error(error.message);
      } else {
        const code = `EXP-PRJ-${Date.now().toString().slice(-5)}`;
        const { error } = await supabaseMobile.from('expenses').insert({
          expense_code: code,
          scope: 'project',
          project_id: project.id,
          category: 'Project Operations',
          title: title.trim() || `${project.name} Input`,
          description: notes.trim() || null,
          amount: val,
          expense_date: today,
          status: canApproveExpense ? 'approved' : 'pending',
          submitted_by: userId,
          approved_by: canApproveExpense ? userId : null,
        });
        if (error) throw new Error(error.message);
      }

      await onSaved();
      Alert.alert('Recorded', `${project.name} updated with ${formatLKR(val)}.`);
      setTitle('');
      setNotes('');
      onClose();
    } catch (err: unknown) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={Boolean(project)} animationType="fade" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,74,31,0.55)', justifyContent: 'center', alignItems: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth, backgroundColor: NGZ_THEME.card, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: NGZ_THEME.border }}>
          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase' }}>
                {project.project_code} • {mode === 'allocate' ? 'ALLOCATE CAPITAL' : mode === 'revenue' ? 'RECORD HARVEST' : 'PROJECT EXPENSE'}
              </Text>
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>{project.name}</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 11 }}>
            {mode !== 'allocate' && (
              <TextInput
                placeholder={mode === 'revenue' ? 'Harvest / Lot Title *' : 'Expense Title *'}
                placeholderTextColor={NGZ_THEME.subtle}
                value={title}
                onChangeText={setTitle}
                style={boxInput}
              />
            )}
            <TextInput
              placeholder="Amount (LKR) *"
              placeholderTextColor={NGZ_THEME.subtle}
              keyboardType="numeric"
              value={amount}
              onChangeText={setAmount}
              style={boxInput}
            />
            <TextInput
              placeholder={mode === 'revenue' ? 'Buyer / Voucher Reference (Optional)' : 'Notes / Vendor (Optional)'}
              placeholderTextColor={NGZ_THEME.subtle}
              value={notes}
              onChangeText={setNotes}
              style={boxInput}
            />
            <TouchableOpacity
              disabled={busy}
              onPress={() => void handleSave()}
              style={{ backgroundColor: NGZ_THEME.lime, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 4 }}
            >
              <Text style={{ color: NGZ_THEME.forest, fontWeight: '800', fontSize: 13.5 }}>
                {busy ? 'Saving...' : 'Confirm & Save to Ledger'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

interface AddExpenseModalProps {
  visible: boolean;
  onClose: () => void;
  userId: string;
  userName?: string;
  userRole?: string;
  userBranchId: string | null | undefined;
  canApprove: boolean;
  canCreateGeneral?: boolean;
  canCreateProject?: boolean;
  canCreateBranch?: boolean;
  branches: Branch[];
  projects: Project[];
  sessionToken: string | null;
  maxWidth: number;
  onSaved: () => Promise<void>;
}

export function AddExpenseModal({
  visible,
  onClose,
  userId,
  userName,
  userRole,
  userBranchId,
  canApprove,
  canCreateGeneral = false,
  canCreateProject = false,
  canCreateBranch = true,
  branches,
  projects,
  sessionToken,
  maxWidth,
  onSaved,
}: AddExpenseModalProps) {
  const allowedScopes: ExpenseScope[] = [
    ...(canCreateBranch ? (['branch'] as ExpenseScope[]) : []),
    ...(canCreateGeneral ? (['general'] as ExpenseScope[]) : []),
    ...(canCreateProject ? (['project'] as ExpenseScope[]) : []),
  ];
  const [scope, setScope] = useState<ExpenseScope>(allowedScopes[0] || 'branch');
  const activeScope: ExpenseScope = allowedScopes.includes(scope) ? scope : allowedScopes[0] || 'branch';
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Operations & Utilities');
  const [amount, setAmount] = useState('25000');
  const [vendor, setVendor] = useState('');
  const [receipt, setReceipt] = useState<{ uri: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const captureReceipt = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission Needed', 'Allow camera access to snap expense receipt.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (!res.canceled && res.assets[0]) {
      setReceipt({ uri: res.assets[0].uri, name: `receipt_${Date.now()}.jpg` });
    }
  };

  const handleSave = async () => {
    if (allowedScopes.length === 0) {
      Alert.alert('Restricted', 'You do not have permission to record expenses.');
      return;
    }
    if (!title.trim() || Number(amount) <= 0) {
      Alert.alert('Required', 'Enter expense title and positive amount.');
      return;
    }
    setBusy(true);
    try {
      const code = `EXP-${activeScope.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-5)}`;
      let receiptMeta: { fileId?: string; fileName?: string; bucketName?: string } = {};

      if (receipt && sessionToken) {
        const upJson = await uploadMobileVaultFile({
          uri: receipt.uri,
          name: receipt.name,
          mimeType: 'image/jpeg',
          category: 'expense',
          entityId: code,
          docType: 'receipt',
          sessionToken,
        });
        receiptMeta = upJson;
      }

      const targetBranchId =
        activeScope === 'branch'
          ? (userBranchId && branches.some((b) => b.id === userBranchId) ? userBranchId : branches[0]?.id || null)
          : null;

      const { error } = await supabaseMobile.from('expenses').insert({
        expense_code: code,
        scope: activeScope,
        branch_id: targetBranchId,
        project_id: activeScope === 'project' ? projects[0]?.id || null : null,
        category,
        title: title.trim(),
        vendor_name: vendor.trim() || null,
        amount: Number(amount),
        expense_date: new Date().toISOString().slice(0, 10),
        receipt_b2_file_id: receiptMeta.fileId || null,
        receipt_b2_file_name: receiptMeta.fileName || null,
        receipt_b2_bucket: receiptMeta.bucketName || null,
        status: canApprove ? 'approved' : 'pending',
        submitted_by: userId,
        approved_by: canApprove ? userId : null,
      });

      if (error) throw new Error(error.message);

      if (!canApprove) {
        void sendMobileDirectEmail({
          sessionToken,
          eventType: 'expense_submitted',
          title: `Pending Expense Voucher: ${title.trim()}`,
          submittedByName: userName || 'Staff Officer',
          submittedByRole: userRole || 'mobile',
          referenceNo: code,
          investorOrVendor: vendor.trim() || category,
          amount: Number(amount),
          documentName: receiptMeta.fileName ? receipt?.name : undefined,
          notes: `${activeScope.toUpperCase()} expense submitted from Android App`,
        });
      }

      await onSaved();
      Alert.alert('Expense Recorded', `${title.trim()} (${formatLKR(amount)}) saved.`);
      setTitle('');
      setVendor('');
      setReceipt(null);
      onClose();
    } catch (err: unknown) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to save expense');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(13,74,31,0.55)', justifyContent: 'center', alignItems: 'center', padding: 14 }}>
        <View style={{ width: '100%', maxWidth, maxHeight: '90%', backgroundColor: NGZ_THEME.card, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: NGZ_THEME.border }}>
          <View style={{ backgroundColor: NGZ_THEME.forest, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ color: NGZ_THEME.lime, fontSize: 10.5, fontWeight: '800' }}>EXPENSE VOUCHER</Text>
              <Text style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: '800' }}>Record Operational Expense</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 18, gap: 11 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {allowedScopes.map((sc) => (
                <TouchableOpacity
                  key={sc}
                  onPress={() => setScope(sc)}
                  style={{
                    flex: 1,
                    paddingVertical: 9,
                    borderRadius: 12,
                    alignItems: 'center',
                    backgroundColor: activeScope === sc ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: activeScope === sc ? NGZ_THEME.lime : NGZ_THEME.muted, textTransform: 'capitalize' }}>
                    {sc}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TextInput placeholder="Expense Title * (e.g. Branch Electricity)" placeholderTextColor={NGZ_THEME.subtle} value={title} onChangeText={setTitle} style={boxInput} />
            <TextInput placeholder="Category (e.g. Salaries, Rent, Light, Water)" placeholderTextColor={NGZ_THEME.subtle} value={category} onChangeText={setCategory} style={boxInput} />
            <TextInput placeholder="Amount (LKR) *" placeholderTextColor={NGZ_THEME.subtle} keyboardType="numeric" value={amount} onChangeText={setAmount} style={boxInput} />
            <TextInput placeholder="Vendor / Payee (Optional)" placeholderTextColor={NGZ_THEME.subtle} value={vendor} onChangeText={setVendor} style={boxInput} />

            <TouchableOpacity
              onPress={() => void captureReceipt()}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: NGZ_THEME.creamAlt, borderRadius: 14, paddingVertical: 11 }}
            >
              <Camera size={16} color={NGZ_THEME.forest} />
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: NGZ_THEME.forest }}>Snap Voucher Receipt (Camera)</Text>
            </TouchableOpacity>

            {receipt && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: NGZ_THEME.limeSoft, padding: 9, borderRadius: 12 }}>
                <CheckCircle2 size={15} color={NGZ_THEME.forest} />
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.forest }}>Receipt Attached</Text>
              </View>
            )}

            <TouchableOpacity
              disabled={busy}
              onPress={() => void handleSave()}
              style={{ backgroundColor: NGZ_THEME.lime, borderRadius: 14, paddingVertical: 13, alignItems: 'center', marginTop: 4 }}
            >
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                {busy ? 'Saving...' : canApprove ? 'Approve & Post Expense' : 'Submit for Admin Approval'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const boxInput = {
  backgroundColor: NGZ_THEME.cream,
  borderWidth: 1,
  borderColor: NGZ_THEME.border,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 11,
  fontSize: 13.5,
  color: NGZ_THEME.ink,
};
