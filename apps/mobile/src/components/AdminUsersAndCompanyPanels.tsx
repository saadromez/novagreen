import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { createClient } from '@supabase/supabase-js';
import type { Branch, RoleType, UserProfile } from '@novagreen/shared';
import { SUPABASE_ANON_KEY, SUPABASE_URL, supabaseMobile } from '../supabase';
import { NGZ_THEME } from '../theme';
import { getConfiguredPortalUrl } from '../vaultStorage';

const ROLE_OPTIONS: Array<{ id: RoleType; label: string }> = [
  { id: 'bdo', label: 'BDO' },
  { id: 'branch_manager', label: 'Branch Manager' },
  { id: 'regional_manager', label: 'Regional Manager' },
  { id: 'zonal_manager', label: 'Zonal Manager' },
  { id: 'management', label: 'Management' },
  { id: 'finance', label: 'Finance' },
  { id: 'hr', label: 'HR' },
  { id: 'super_admin', label: 'Super Admin' },
];

export function MobileUsersManagerPanel(props: {
  currentUser: UserProfile;
  staffUsers: UserProfile[];
  branches: Branch[];
  onRefresh: () => Promise<void>;
  onDeleteUser: (u: UserProfile) => void;
}) {
  const { currentUser, staffUsers, branches, onRefresh, onDeleteUser } = props;
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);

  // Create form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [nic, setNic] = useState('');
  const [role, setRole] = useState<RoleType>('bdo');
  const [branchId, setBranchId] = useState<string>('');

  // Edit form
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editNic, setEditNic] = useState('');
  const [editRole, setEditRole] = useState<RoleType>('bdo');
  const [editBranchId, setEditBranchId] = useState<string>('');
  const [editTarget, setEditTarget] = useState('500000');
  const [editActive, setEditActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');

  const openEdit = (u: UserProfile) => {
    setEditingUser(u);
    setEditName(u.full_name || '');
    setEditPhone(u.phone || '');
    setEditNic(u.nic || '');
    setEditRole(u.role);
    setEditBranchId(u.branch_id || '');
    setEditTarget(String(u.monthly_target || 500000));
    setEditActive(u.is_active !== false);
    setEditNewPassword('');
  };

  const handleCreateUser = async () => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    if (!cleanName || !cleanEmail || password.trim().length < 6) {
      Alert.alert('Missing Details', 'Full Name, Email, and Password (min 6 characters) are required.');
      return;
    }
    setBusy(true);
    try {
      // Use isolated non-persisting auth client so Admin stays logged in
      const isolatedAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data: signUpData, error: signErr } = await isolatedAuth.auth.signUp({
        email: cleanEmail,
        password: password.trim(),
        options: { data: { full_name: cleanName, role } },
      });
      if (signErr || !signUpData.user) {
        throw new Error(signErr?.message || 'Unable to create auth account');
      }
      const uid = signUpData.user.id;
      const { error: profErr } = await supabaseMobile.from('user_profiles').upsert({
        id: uid,
        email: cleanEmail,
        full_name: cleanName,
        employee_code: `EMP-${uid.slice(0, 6).toUpperCase()}`,
        phone: phone.trim() || null,
        nic: nic.trim() || null,
        role,
        branch_id: branchId || null,
        monthly_target: 500000,
        is_active: true,
      });
      if (profErr) throw new Error(profErr.message);

      setFullName('');
      setEmail('');
      setPassword('');
      setPhone('');
      setNic('');
      setRole('bdo');
      setBranchId('');
      setShowCreate(false);
      await onRefresh();
      Alert.alert('User Created', `${cleanName} (${role.replace(/_/g, ' ')}) created successfully.`);
    } catch (err) {
      Alert.alert('Create Failed', err instanceof Error ? err.message : 'Unable to create user');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingUser || !editName.trim()) {
      Alert.alert('Required', 'Full name cannot be empty.');
      return;
    }
    const trimmedNewPw = editNewPassword.trim();
    if (trimmedNewPw && trimmedNewPw.length < 6) {
      Alert.alert('Weak Password', 'Reset password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      let updatedViaPortal = false;
      if (trimmedNewPw) {
        const portalUrl = await getConfiguredPortalUrl();
        const { data: sessData } = await supabaseMobile.auth.getSession();
        const token = sessData?.session?.access_token;
        if (portalUrl && token) {
          const res = await fetch(`${portalUrl}/api/admin/users`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              id: editingUser.id,
              full_name: editName.trim(),
              phone: editPhone.trim() || null,
              nic: editNic.trim() || null,
              role: editRole,
              branch_id: editBranchId || null,
              monthly_target: Number(editTarget) || 500000,
              is_active: editActive,
              new_password: trimmedNewPw,
            }),
          });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error((body as { error?: string })?.error || `HTTP ${res.status}`);
          }
          updatedViaPortal = true;
        } else {
          throw new Error('Server portal session unavailable for direct password reset. Please reset from the Web/Desktop portal or ask the user to tap Forgot Password.');
        }
      }

      if (!updatedViaPortal) {
        const { error } = await supabaseMobile
          .from('user_profiles')
          .update({
            full_name: editName.trim(),
            phone: editPhone.trim() || null,
            nic: editNic.trim() || null,
            role: editRole,
            branch_id: editBranchId || null,
            monthly_target: Number(editTarget) || 500000,
            is_active: editActive,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingUser.id);
        if (error) throw new Error(error.message);
      }

      setEditingUser(null);
      setEditNewPassword('');
      await onRefresh();
      Alert.alert(
        'Updated',
        trimmedNewPw
          ? `${editName.trim()} updated and password reset successfully.`
          : `${editName.trim()} updated successfully.`
      );
    } catch (err) {
      Alert.alert('Update Failed', err instanceof Error ? err.message : 'Unable to update user');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Staff &amp; User Accounts ({staffUsers.length})</Text>
        <TouchableOpacity
          onPress={() => setShowCreate((v) => !v)}
          style={styles.primaryBtn}
        >
          <Text style={styles.primaryBtnText}>{showCreate ? 'Close' : '+ Create User'}</Text>
        </TouchableOpacity>
      </View>

      {showCreate && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Create New Staff Account</Text>
          <TextInput
            placeholder="Full Name *"
            placeholderTextColor={NGZ_THEME.subtle}
            value={fullName}
            onChangeText={setFullName}
            style={styles.input}
          />
          <TextInput
            placeholder="Login Email *"
            placeholderTextColor={NGZ_THEME.subtle}
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            style={styles.input}
          />
          <TextInput
            placeholder="Temporary Password (min 6 chars) *"
            placeholderTextColor={NGZ_THEME.subtle}
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            style={styles.input}
          />
          <TextInput
            placeholder="Mobile Phone (e.g. 077...)"
            placeholderTextColor={NGZ_THEME.subtle}
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            style={styles.input}
          />
          <TextInput
            placeholder="NIC Number (optional)"
            placeholderTextColor={NGZ_THEME.subtle}
            value={nic}
            onChangeText={setNic}
            style={styles.input}
          />

          <Text style={styles.label}>Role</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {ROLE_OPTIONS.map((r) => (
              <TouchableOpacity
                key={r.id}
                onPress={() => setRole(r.id)}
                style={[styles.chip, role === r.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, role === r.id && styles.chipTextActive]}>{r.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {branches.length > 0 && (
            <>
              <Text style={styles.label}>Branch (Optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <TouchableOpacity
                  onPress={() => setBranchId('')}
                  style={[styles.chip, !branchId && styles.chipActive]}
                >
                  <Text style={[styles.chipText, !branchId && styles.chipTextActive]}>None / HQ</Text>
                </TouchableOpacity>
                {branches.map((b) => (
                  <TouchableOpacity
                    key={b.id}
                    onPress={() => setBranchId(b.id)}
                    style={[styles.chip, branchId === b.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, branchId === b.id && styles.chipTextActive]}>{b.name}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>
          )}

          <TouchableOpacity
            disabled={busy}
            onPress={() => void handleCreateUser()}
            style={[styles.submitBtn, busy && { opacity: 0.6 }]}
          >
            <Text style={styles.submitBtnText}>{busy ? 'Creating...' : 'Create User Account'}</Text>
          </TouchableOpacity>
        </View>
      )}

      {editingUser && (
        <View style={[styles.card, { borderColor: NGZ_THEME.forest, borderWidth: 1.5 }]}>
          <Text style={styles.cardTitle}>Edit User: {editingUser.email}</Text>
          <TextInput
            placeholder="Full Name *"
            placeholderTextColor={NGZ_THEME.subtle}
            value={editName}
            onChangeText={setEditName}
            style={styles.input}
          />
          <TextInput
            placeholder="Mobile Phone"
            placeholderTextColor={NGZ_THEME.subtle}
            keyboardType="phone-pad"
            value={editPhone}
            onChangeText={setEditPhone}
            style={styles.input}
          />
          <TextInput
            placeholder="NIC Number"
            placeholderTextColor={NGZ_THEME.subtle}
            value={editNic}
            onChangeText={setEditNic}
            style={styles.input}
          />
          <TextInput
            placeholder="Monthly Target (LKR)"
            placeholderTextColor={NGZ_THEME.subtle}
            keyboardType="numeric"
            value={editTarget}
            onChangeText={setEditTarget}
            style={styles.input}
          />

          <Text style={styles.label}>Role</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {ROLE_OPTIONS.map((r) => (
              <TouchableOpacity
                key={r.id}
                onPress={() => setEditRole(r.id)}
                style={[styles.chip, editRole === r.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, editRole === r.id && styles.chipTextActive]}>{r.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={styles.label}>Account Status</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              onPress={() => setEditActive(true)}
              style={[styles.chip, editActive && styles.chipActive, { flex: 1, alignItems: 'center' }]}
            >
              <Text style={[styles.chipText, editActive && styles.chipTextActive]}>Active</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setEditActive(false)}
              style={[styles.chip, !editActive && { backgroundColor: NGZ_THEME.roseBg, borderColor: '#FECDD3' }, { flex: 1, alignItems: 'center' }]}
            >
              <Text style={[styles.chipText, !editActive && { color: NGZ_THEME.roseInk }]}>Inactive</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Reset Password (Optional)</Text>
          <TextInput
            placeholder="Leave blank to keep existing password (min 6 chars)"
            placeholderTextColor={NGZ_THEME.subtle}
            secureTextEntry
            value={editNewPassword}
            onChangeText={setEditNewPassword}
            style={styles.input}
          />

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <TouchableOpacity
              onPress={() => setEditingUser(null)}
              style={[styles.secondaryBtn, { flex: 1 }]}
            >
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={() => void handleSaveEdit()}
              style={[styles.submitBtn, { flex: 1.5 }, busy && { opacity: 0.6 }]}
            >
              <Text style={styles.submitBtnText}>{busy ? 'Saving...' : 'Save Changes'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {staffUsers.map((u) => {
        const br = branches.find((b) => b.id === u.branch_id);
        return (
          <View key={u.id} style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: NGZ_THEME.ink }}>
                  {u.full_name} {u.is_active === false ? '(Inactive)' : ''}
                </Text>
                <Text style={styles.sub}>{u.email}</Text>
                <Text style={styles.sub}>
                  {u.role.replace(/_/g, ' ').toUpperCase()} • {u.phone || 'No phone'} • {br?.name || 'HQ'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity onPress={() => openEdit(u)} style={styles.smallEditBtn}>
                  <Text style={styles.smallEditText}>Edit</Text>
                </TouchableOpacity>
                {u.id !== currentUser.id && (
                  <TouchableOpacity onPress={() => onDeleteUser(u)} style={styles.smallDelBtn}>
                    <Text style={styles.smallDelText}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function MobileCompanyProfilePanel(props: { currentUser: UserProfile }) {
  const { currentUser } = props;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [rawSettings, setRawSettings] = useState<Record<string, unknown>>({});
  const [companyName, setCompanyName] = useState('Nova Green Zest (Pvt) Ltd.');
  const [regNo, setRegNo] = useState('');
  const [primaryPhone, setPrimaryPhone] = useState('');
  const [mobileNumbers, setMobileNumbers] = useState<string[]>([]);
  const [newMobile, setNewMobile] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [branchNotes, setBranchNotes] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data } = await supabaseMobile
          .from('system_settings')
          .select('value')
          .eq('key', 'company_profile')
          .maybeSingle();
        if (active && data?.value && typeof data.value === 'object') {
          const v = data.value as Record<string, unknown>;
          setRawSettings(v);
          setCompanyName(String(v.company_name || 'Nova Green Zest (Pvt) Ltd.'));
          setRegNo(String(v.registration_no || ''));
          setPrimaryPhone(String(v.primary_phone || ''));
          setMobileNumbers(
            Array.isArray(v.mobile_numbers) ? v.mobile_numbers.map((x) => String(x)).filter(Boolean) : []
          );
          setEmail(String(v.email || ''));
          setWebsite(String(v.website || ''));
          setAddress(String(v.address || ''));
          setBranchNotes(String(v.branch_notes || ''));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextPayload = {
        ...rawSettings,
        company_name: companyName.trim() || 'Nova Green Zest (Pvt) Ltd.',
        registration_no: regNo.trim(),
        primary_phone: primaryPhone.trim(),
        mobile_numbers: mobileNumbers.map((m) => m.trim()).filter(Boolean),
        email: email.trim(),
        website: website.trim(),
        address: address.trim(),
        branch_notes: branchNotes.trim(),
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabaseMobile.from('system_settings').upsert({
        key: 'company_profile',
        value: nextPayload,
        updated_by: currentUser.id,
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      setRawSettings(nextPayload);
      Alert.alert('Saved', 'Company Profile, Mobile Numbers & Address updated across Desktop & Mobile.');
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : 'Unable to save company settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.card}>
        <Text style={styles.sub}>Loading company profile...</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.sectionTitle}>Company Profile, Mobile Numbers &amp; Address</Text>
      <Text style={styles.sub}>Changes sync live to Desktop, Web &amp; Android.</Text>

      <Text style={styles.label}>Company Legal Name</Text>
      <TextInput value={companyName} onChangeText={setCompanyName} style={styles.input} />

      <Text style={styles.label}>Business Registration No</Text>
      <TextInput
        value={regNo}
        onChangeText={setRegNo}
        placeholder="e.g. PV 00291482"
        placeholderTextColor={NGZ_THEME.subtle}
        style={styles.input}
      />

      <Text style={styles.label}>Primary Hotline / Mobile</Text>
      <TextInput
        value={primaryPhone}
        onChangeText={setPrimaryPhone}
        placeholder="+94 77 123 4567"
        placeholderTextColor={NGZ_THEME.subtle}
        keyboardType="phone-pad"
        style={styles.input}
      />

      <Text style={styles.label}>Additional Company Mobile Numbers</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput
          value={newMobile}
          onChangeText={setNewMobile}
          placeholder="Add mobile / WhatsApp no"
          placeholderTextColor={NGZ_THEME.subtle}
          keyboardType="phone-pad"
          style={[styles.input, { flex: 1 }]}
        />
        <TouchableOpacity
          onPress={() => {
            const c = newMobile.trim();
            if (!c) return;
            setMobileNumbers((prev) => [...prev, c]);
            setNewMobile('');
          }}
          style={styles.primaryBtn}
        >
          <Text style={styles.primaryBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>
      {mobileNumbers.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {mobileNumbers.map((num, idx) => (
            <View
              key={`${num}-${idx}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: '#ECFDF5',
                borderWidth: 1,
                borderColor: '#A7F3D0',
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: NGZ_THEME.forest }}>{num}</Text>
              <TouchableOpacity
                onPress={() => setMobileNumbers((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Text style={{ fontSize: 14, fontWeight: '900', color: NGZ_THEME.roseInk }}>×</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.label}>Official Email</Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        placeholder="info@novagreenzest.lk"
        placeholderTextColor={NGZ_THEME.subtle}
        autoCapitalize="none"
        keyboardType="email-address"
        style={styles.input}
      />

      <Text style={styles.label}>Website</Text>
      <TextInput
        value={website}
        onChangeText={setWebsite}
        placeholder="https://novagreenzest.lk"
        placeholderTextColor={NGZ_THEME.subtle}
        autoCapitalize="none"
        style={styles.input}
      />

      <Text style={styles.label}>Head Office Registered Address</Text>
      <TextInput
        value={address}
        onChangeText={setAddress}
        placeholder="No. ..., Street, City, Sri Lanka"
        placeholderTextColor={NGZ_THEME.subtle}
        multiline
        numberOfLines={3}
        style={[styles.input, { minHeight: 74, textAlignVertical: 'top' }]}
      />

      <Text style={styles.label}>Branch / Office Notes (Optional)</Text>
      <TextInput
        value={branchNotes}
        onChangeText={setBranchNotes}
        placeholder="Regional office addresses or support hours..."
        placeholderTextColor={NGZ_THEME.subtle}
        multiline
        numberOfLines={2}
        style={[styles.input, { minHeight: 54, textAlignVertical: 'top' }]}
      />

      <TouchableOpacity
        disabled={saving}
        onPress={() => void handleSave()}
        style={[styles.submitBtn, { marginTop: 6 }, saving && { opacity: 0.6 }]}
      >
        <Text style={styles.submitBtnText}>{saving ? 'Saving...' : 'Save Company Profile'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '900', color: NGZ_THEME.ink },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    padding: 14,
    gap: 8,
  },
  cardTitle: { fontSize: 13.5, fontWeight: '900', color: NGZ_THEME.forest },
  label: { fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.muted, marginTop: 2 },
  sub: { fontSize: 11.5, color: NGZ_THEME.muted },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: NGZ_THEME.ink,
  },
  primaryBtn: {
    backgroundColor: NGZ_THEME.forest,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    justifyContent: 'center',
  },
  primaryBtnText: { color: NGZ_THEME.lime, fontWeight: '800', fontSize: 12 },
  submitBtn: {
    backgroundColor: NGZ_THEME.forest,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  submitBtnText: { color: NGZ_THEME.lime, fontWeight: '900', fontSize: 13 },
  secondaryBtn: {
    backgroundColor: NGZ_THEME.creamAlt,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: NGZ_THEME.ink, fontWeight: '700', fontSize: 12.5 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: NGZ_THEME.border,
  },
  chipActive: { backgroundColor: NGZ_THEME.forest, borderColor: NGZ_THEME.forest },
  chipText: { fontSize: 11.5, fontWeight: '700', color: NGZ_THEME.ink },
  chipTextActive: { color: NGZ_THEME.lime },
  smallEditBtn: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallEditText: { fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest },
  smallDelBtn: {
    backgroundColor: NGZ_THEME.roseBg,
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallDelText: { fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.roseInk },
});
