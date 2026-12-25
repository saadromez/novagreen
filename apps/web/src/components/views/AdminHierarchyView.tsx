'use client';

import { TerritoryDirectoryPanel } from '@/components/TerritoryDirectoryPanel';

import React, { useEffect, useRef, useState } from 'react';
import {
  MapPin,
  Shield,
  UserPlus,
  Plus,
  Check,
  X,
  History,
  Trash2,
  Download,
  FileText,
} from 'lucide-react';
import {
  DEFAULT_ROLE_PERMISSIONS,
  resolveEffectivePermissions,
  ROLE_LABELS,
  SRI_LANKA_DISTRICTS,
  canPerform,
  formatLKR,
  type Branch,
  type PermissionMatrix,
  type Region,
  type RoleType,
  type UserProfile,
  type Zone,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import { executeAdminDelete } from '@/lib/adminDelete';
import { exportBrandedPdf, exportMultiSheetExcel } from '@/lib/exports';
import { InfoTip } from '@/components/InfoTip';

export function AdminHierarchyView() {
  const {
    currentUser,
    permissions,
    zones,
    regions,
    branches,
    users,
    roleTemplates,
    auditLogs,
    refreshAll,
    refreshUsers,
    apiFetch,
  } = useApp();

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const canManageHierarchy = isSuperAdmin || canPerform(permissions, 'admin', 'manage_hierarchy');
  const canManageUsersTab =
    isSuperAdmin ||
    canPerform(permissions, 'admin', 'manage_users') ||
    canPerform(permissions, 'admin', 'manage_permissions');
  const canViewAuditTab = isSuperAdmin || canPerform(permissions, 'admin', 'view_audit_logs');
  const [tab, setTab] = useState<'hierarchy' | 'users' | 'audit'>(
    canManageHierarchy ? 'hierarchy' : canManageUsersTab ? 'users' : 'audit'
  );
  const activeAdminTab: 'hierarchy' | 'users' | 'audit' =
    tab === 'hierarchy' && canManageHierarchy
      ? 'hierarchy'
      : tab === 'users' && canManageUsersTab
      ? 'users'
      : tab === 'audit' && canViewAuditTab
      ? 'audit'
      : canManageHierarchy
      ? 'hierarchy'
      : canManageUsersTab
      ? 'users'
      : 'audit';
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create Zone form
  const [zoneForm, setZoneForm] = useState({
    name: '',
    code: '',
    color: '#B8F22C',
    monthly_target: 10000000,
    assigned_districts: [] as string[],
  });

  // Create Region form
  const [regionForm, setRegionForm] = useState({
    zone_id: zones[0]?.id || '',
    name: '',
    code: '',
    color: '#10B981',
    monthly_target: 4000000,
    assigned_districts: [] as string[],
  });

  // Create Branch form
  const [branchForm, setBranchForm] = useState({
    region_id: regions[0]?.id || '',
    name: '',
    code: '',
    address: '',
    district_code: 'LK-11',
    latitude: 6.9271,
    longitude: 79.8612,
    monthly_target: 2000000,
  });

  // Create User form
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [createUserError, setCreateUserError] = useState<string | null>(null);
  const createNameInputRef = useRef<HTMLInputElement | null>(null);
  const [userForm, setUserForm] = useState({
    email: '',
    password: '',
    full_name: '',
    phone: '',
    role: 'bdo' as RoleType,
    zone_id: '',
    region_id: '',
    branch_id: '',
    reports_to_id: '',
    commission_rate_override: '',
    monthly_target: 1000000,
  });

  useEffect(() => {
    if (!showCreateUser) return;
    setCreatingUser(false);
    const desk = (
      window as unknown as { novagreenDesktop?: { refocusWindow?: () => Promise<unknown> } }
    ).novagreenDesktop;
    if (desk?.refocusWindow) {
      void desk.refocusWindow().catch(() => {});
    }
    try {
      window.focus();
    } catch {}
    const timer = setTimeout(() => {
      createNameInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [showCreateUser]);

  // Edit User Permissions modal
  const [permUser, setPermUser] = useState<UserProfile | null>(null);
  const [savingPerms, setSavingPerms] = useState(false);
  const [permModalError, setPermModalError] = useState<string | null>(null);
  const [permDraft, setPermDraft] = useState<PermissionMatrix>(DEFAULT_ROLE_PERMISSIONS.bdo);
  const [overrideRateDraft, setOverrideRateDraft] = useState<string>('');
  const [editRoleDraft, setEditRoleDraft] = useState<RoleType>('bdo');
  const [editPhoneDraft, setEditPhoneDraft] = useState<string>('');
  const [editZoneDraft, setEditZoneDraft] = useState<string>('');
  const [editRegionDraft, setEditRegionDraft] = useState<string>('');
  const [editBranchDraft, setEditBranchDraft] = useState<string>('');
  const [editReportsToDraft, setEditReportsToDraft] = useState<string>('');
  const [editTargetDraft, setEditTargetDraft] = useState<number>(500000);
  const [editNewPasswordDraft, setEditNewPasswordDraft] = useState<string>('');

  const canAccessAdminPanel =
    isSuperAdmin ||
    canPerform(permissions, 'admin', 'manage_users') ||
    canPerform(permissions, 'admin', 'manage_permissions') ||
    canPerform(permissions, 'admin', 'manage_hierarchy') ||
    canPerform(permissions, 'admin', 'view_audit_logs');

  if (!canAccessAdminPanel) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2 shadow-sm">
        <Shield className="w-8 h-8 text-rose-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Administrator Access Only</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Only authorized Administrator accounts can create users, edit staff permissions, or manage Sri Lanka territories.
        </p>
      </div>
    );
  }

  const toggleDistrict = (list: string[], code: string): string[] =>
    list.includes(code) ? list.filter((c) => c !== code) : [...list, code];

  const handleCreateZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await getSupabaseBrowser().from('zones').insert({
      name: zoneForm.name,
      code: zoneForm.code.toUpperCase(),
      color: zoneForm.color,
      monthly_target: Number(zoneForm.monthly_target),
      assigned_districts: zoneForm.assigned_districts,
    });
    if (error) return setFeedback(error.message);
    await refreshUsers();
    void refreshAll();
    setZoneForm({ name: '', code: '', color: '#B8F22C', monthly_target: 10000000, assigned_districts: [] });
    setFeedback('Custom Zone saved successfully.');
  };

  const handleCreateRegion = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await getSupabaseBrowser().from('regions').insert({
      zone_id: regionForm.zone_id,
      name: regionForm.name,
      code: regionForm.code.toUpperCase(),
      color: regionForm.color,
      monthly_target: Number(regionForm.monthly_target),
      assigned_districts: regionForm.assigned_districts,
    });
    if (error) return setFeedback(error.message);
    await refreshUsers();
    void refreshAll();
    setRegionForm({ ...regionForm, name: '', code: '', assigned_districts: [] });
    setFeedback('Region saved successfully.');
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await getSupabaseBrowser().from('branches').insert({
      region_id: branchForm.region_id,
      name: branchForm.name,
      code: branchForm.code.toUpperCase(),
      address: branchForm.address || null,
      district_code: branchForm.district_code,
      latitude: Number(branchForm.latitude),
      longitude: Number(branchForm.longitude),
      monthly_target: Number(branchForm.monthly_target),
    });
    if (error) return setFeedback(error.message);
    await refreshUsers();
    void refreshAll();
    setBranchForm({ ...branchForm, name: '', code: '', address: '' });
    setFeedback('Branch created and plotted.');
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingUser) return;
    setCreatingUser(true);
    setCreateUserError(null);
    try {
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userForm),
      });
      const rawText = await res.text();
      let json: { error?: string; ok?: boolean } = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        json = { error: rawText || `HTTP ${res.status}` };
      }
      if (!res.ok) {
        setCreateUserError(json.error || 'Failed to create user');
        return;
      }
      const createdName = userForm.full_name;
      await refreshUsers();
      setShowCreateUser(false);
      setUserForm({
        email: '',
        password: '',
        full_name: '',
        phone: '',
        role: 'bdo',
        zone_id: '',
        region_id: '',
        branch_id: '',
        reports_to_id: '',
        commission_rate_override: '',
        monthly_target: 1000000,
      });
      setFeedback(`Staff account ${createdName} created!`);
      void refreshAll();
    } catch (err) {
      setCreateUserError(err instanceof Error ? err.message : 'Network error while creating user');
    } finally {
      setCreatingUser(false);
    }
  };

  const openPermissionModal = (u: UserProfile) => {
    setPermModalError(null);
    setPermUser(u);
    setPermDraft(resolveEffectivePermissions(u, roleTemplates));
    setOverrideRateDraft(u.commission_rate_override !== null && u.commission_rate_override !== undefined ? String(u.commission_rate_override) : '');
    setEditRoleDraft(u.role);
    setEditPhoneDraft(u.phone || '');
    setEditZoneDraft(u.zone_id || '');
    setEditRegionDraft(u.region_id || '');
    setEditBranchDraft(u.branch_id || '');
    setEditReportsToDraft(u.reports_to_id || '');
    setEditTargetDraft(Number(u.monthly_target || 500000));
    setEditNewPasswordDraft('');
  };

  const saveUserPermissions = async () => {
    if (!permUser || savingPerms) return;
    if (editNewPasswordDraft.trim() && editNewPasswordDraft.trim().length < 6) {
      setPermModalError('New password must be at least 6 characters.');
      return;
    }
    setSavingPerms(true);
    setPermModalError(null);
    try {
      const rateVal = overrideRateDraft.trim() === '' ? null : Number(overrideRateDraft);
      const effectivePayloadPerms = resolveEffectivePermissions(
        { ...permUser, role: editRoleDraft, custom_permissions: permDraft },
        roleTemplates
      );

      const res = await apiFetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: permUser.id,
          role: editRoleDraft,
          phone: editPhoneDraft.trim() || null,
          zone_id: editZoneDraft || null,
          region_id: editRegionDraft || null,
          branch_id: editBranchDraft || null,
          reports_to_id: editReportsToDraft || null,
          monthly_target: editTargetDraft,
          custom_permissions: effectivePayloadPerms,
          commission_rate_override: rateVal,
          ...(editNewPasswordDraft.trim() ? { new_password: editNewPasswordDraft.trim() } : {}),
        }),
      });
      const rawText = await res.text();
      let json: { error?: string; ok?: boolean } = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        json = { error: rawText || `HTTP ${res.status}` };
      }
      if (!res.ok) {
        setPermModalError(json.error || 'Update failed');
        return;
      }
      const targetName = permUser.full_name;
      const didResetPw = Boolean(editNewPasswordDraft.trim());
      await refreshUsers();
      setPermUser(null);
      setEditNewPasswordDraft('');
      setFeedback(
        didResetPw
          ? `Updated permissions & reset password for ${targetName}`
          : `Updated granular permissions & assignment for ${targetName}`
      );
      void refreshAll();
    } catch (err) {
      setPermModalError(err instanceof Error ? err.message : 'Network error updating permissions');
    } finally {
      setSavingPerms(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-slate-900">Territories &amp; Staff</h1>
          <InfoTip text="Manage zones, regions, branches, staff roles, and permissions." />
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-sm font-medium flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)}><X className="w-4 h-4 text-white" /></button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {canManageHierarchy && (
          <button
            onClick={() => setTab('hierarchy')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              activeAdminTab === 'hierarchy' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            <MapPin className="w-4 h-4" /> Custom Sri Lanka Zones, Regions &amp; Branches
          </button>
        )}
        {canManageUsersTab && (
          <button
            onClick={() => setTab('users')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              activeAdminTab === 'users' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            <Shield className="w-4 h-4" /> Staff &amp; User-Wise Permissions ({users.length})
          </button>
        )}
        {canViewAuditTab && (
          <button
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              activeAdminTab === 'audit' ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            <History className="w-4 h-4" /> Security Audit Log
          </button>
        )}
      </div>

      {activeAdminTab === 'hierarchy' && canManageHierarchy && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* Custom Zone Builder */}
          <form onSubmit={handleCreateZone} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h3 className="font-bold text-slate-900">1. Create Custom Zone</h3>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <input required placeholder="Zone Name *" value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              <input required placeholder="Code (e.g. Z-NORTH) *" value={zoneForm.code} onChange={(e) => setZoneForm({ ...zoneForm, code: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label>
                <span className="text-slate-500 block mb-1">Zone Map Color</span>
                <input type="color" value={zoneForm.color} onChange={(e) => setZoneForm({ ...zoneForm, color: e.target.value })} className="w-full h-9 rounded-xl border border-slate-200 p-1" />
              </label>
              <label>
                <span className="text-slate-500 block mb-1">Monthly Target (Rs.)</span>
                <input type="number" value={zoneForm.monthly_target} onChange={(e) => setZoneForm({ ...zoneForm, monthly_target: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
            </div>
            <div>
              <div className="text-xs text-slate-500 mb-1.5">Assign Sri Lanka Districts to Zone:</div>
              <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto p-2 rounded-xl bg-slate-50 border border-slate-200">
                {SRI_LANKA_DISTRICTS.map((d) => {
                  const selected = zoneForm.assigned_districts.includes(d.code);
                  return (
                    <button
                      type="button"
                      key={d.code}
                      onClick={() => setZoneForm({ ...zoneForm, assigned_districts: toggleDistrict(zoneForm.assigned_districts, d.code) })}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                        selected ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      {d.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer">
              + Create Custom Zone
            </button>
            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
              {zones.map((z) => (
                <div key={z.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: z.color }} /> {z.name}
                  </span>
                  <span className="text-slate-400">{z.assigned_districts.length} districts</span>
                </div>
              ))}
            </div>
          </form>

          {/* Custom Region Builder */}
          <form onSubmit={handleCreateRegion} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h3 className="font-bold text-slate-900">2. Create Custom Region</h3>
            <select required value={regionForm.zone_id} onChange={(e) => setRegionForm({ ...regionForm, zone_id: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">-- Select Parent Zone --</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <input required placeholder="Region Name *" value={regionForm.name} onChange={(e) => setRegionForm({ ...regionForm, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              <input required placeholder="Code (e.g. R-MAT) *" value={regionForm.code} onChange={(e) => setRegionForm({ ...regionForm, code: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            </div>
            <label className="block text-xs">
              <span className="text-slate-500 block mb-1">Monthly Target (Rs.)</span>
              <input type="number" value={regionForm.monthly_target} onChange={(e) => setRegionForm({ ...regionForm, monthly_target: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <div>
              <div className="text-xs text-slate-500 mb-1.5">Assign Districts to Region:</div>
              <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto p-2 rounded-xl bg-slate-50 border border-slate-200">
                {SRI_LANKA_DISTRICTS.map((d) => {
                  const selected = regionForm.assigned_districts.includes(d.code);
                  return (
                    <button
                      type="button"
                      key={d.code}
                      onClick={() => setRegionForm({ ...regionForm, assigned_districts: toggleDistrict(regionForm.assigned_districts, d.code) })}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                        selected ? 'bg-[#0D4A1F] text-[#C4E344]' : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      {d.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <button type="submit" className="w-full py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer">
              + Create Custom Region
            </button>
            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs max-h-40 overflow-y-auto">
              {regions.map((r) => (
                <div key={r.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                  <span className="font-semibold">{r.name}</span>
                  <span className="text-slate-400">{formatLKR(r.monthly_target, true)}</span>
                </div>
              ))}
            </div>
          </form>

          {/* Branch Pin Builder */}
          <form onSubmit={handleCreateBranch} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <h3 className="font-bold text-slate-900">3. Create &amp; Plot Branch Pin</h3>
            <select required value={branchForm.region_id} onChange={(e) => setBranchForm({ ...branchForm, region_id: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">-- Select Parent Region --</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <input required placeholder="Branch Name *" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              <input required placeholder="Code (BR-MAT-01) *" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
            </div>
            <input placeholder="Street Address" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            <div className="grid grid-cols-3 gap-2 text-xs">
              <label>
                <span className="text-slate-500 block mb-1">District</span>
                <select
                  value={branchForm.district_code}
                  onChange={(e) => {
                    const dist = SRI_LANKA_DISTRICTS.find((d) => d.code === e.target.value);
                    setBranchForm({
                      ...branchForm,
                      district_code: e.target.value,
                      latitude: dist?.centerLat || branchForm.latitude,
                      longitude: dist?.centerLng || branchForm.longitude,
                    });
                  }}
                  className="w-full rounded-xl border border-slate-200 px-2 py-2"
                >
                  {SRI_LANKA_DISTRICTS.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
                </select>
              </label>
              <label>
                <span className="text-slate-500 block mb-1">Latitude</span>
                <input type="number" step="0.0001" value={branchForm.latitude} onChange={(e) => setBranchForm({ ...branchForm, latitude: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-2 py-2" />
              </label>
              <label>
                <span className="text-slate-500 block mb-1">Longitude</span>
                <input type="number" step="0.0001" value={branchForm.longitude} onChange={(e) => setBranchForm({ ...branchForm, longitude: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-2 py-2" />
              </label>
            </div>
            <label className="block text-xs">
              <span className="text-slate-500 block mb-1">Monthly Target (Rs.)</span>
              <input type="number" value={branchForm.monthly_target} onChange={(e) => setBranchForm({ ...branchForm, monthly_target: Number(e.target.value) })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <button type="submit" className="w-full py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer">
              + Create &amp; Plot Branch
            </button>
            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs max-h-40 overflow-y-auto">
              {branches.map((b) => (
                <div key={b.id} className="flex items-center justify-between p-2 rounded-lg bg-slate-50">
                  <span className="font-semibold">{b.name}</span>
                  <span className="text-slate-400">{b.latitude.toFixed(2)}, {b.longitude.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </form>

          {/* Full Created Territory Directory: View, Edit, Reassign, and Delete */}
          <div className="lg:col-span-3 col-span-full">
            <TerritoryDirectoryPanel />
          </div>
        </div>
      )}

      {activeAdminTab === 'users' && canManageUsersTab && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => {
                setCreateUserError(null);
                setShowCreateUser(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Add Staff Account
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="text-xs uppercase text-slate-400 border-b border-slate-100 bg-slate-50/50">
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Territory Scope</th>
                  <th className="py-3 px-4">Commission %</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4 text-right">Permissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const z = zones.find((x) => x.id === u.zone_id);
                  const r = regions.find((x) => x.id === u.region_id);
                  const b = branches.find((x) => x.id === u.branch_id);
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{u.full_name}</div>
                        <div className="text-xs text-slate-400">{u.email} • {u.employee_code}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 text-xs font-semibold">
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {b?.name || r?.name || z?.name || 'National / HO'}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {u.commission_rate_override !== null && u.commission_rate_override !== undefined
                          ? `${u.commission_rate_override}% (Custom)`
                          : 'Role/Plan Default'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{formatLKR(u.monthly_target, true)}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openPermissionModal(u)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D4A1F] text-[#C4E344] text-xs font-semibold cursor-pointer"
                          >
                            <Shield className="w-3.5 h-3.5" /> Edit Permissions &amp; %
                          </button>
                          {(currentUser?.role === 'super_admin' || canPerform(permissions, 'admin', 'manage_users')) &&
                            u.id !== currentUser?.id && (
                              <button
                                type="button"
                                title={`Delete ${u.full_name}`}
                                onClick={async () => {
                                  const res = await executeAdminDelete(apiFetch, {
                                    entityType: 'employee',
                                    id: u.id,
                                    label: `${u.full_name} (${ROLE_LABELS[u.role]})`,
                                    warning:
                                      'Their login account and unpaid/pending commission ledger entries will be removed. Proposals submitted by them will be preserved under Head Office.',
                                  });
                                  if (res.error) {
                                    setFeedback(`Error: ${res.error}`);
                                  } else if (res.deleted) {
                                    setFeedback(`Employee deleted: ${res.deletedLabel}`);
                                    await refreshAll();
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeAdminTab === 'audit' && canViewAuditTab && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div>
              <h3 className="text-sm font-bold text-slate-900">System Security &amp; Configuration Audit Log</h3>
              <p className="text-xs text-slate-500">
                Tracks approvals, rate adjustments, gateway updates, and role permission changes ({auditLogs.length} entries).
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  exportMultiSheetExcel(
                    [
                      {
                        sheetName: 'Security Audit Log',
                        rows: auditLogs.map((a) => ({
                          Timestamp: new Date(a.created_at).toLocaleString(),
                          Actor: a.actor_name,
                          Role: a.actor_role,
                          Action: a.action,
                          Entity: a.entity_type,
                          Details: JSON.stringify(a.details || {}),
                        })),
                      },
                    ],
                    `NGZ-Security-Audit-Log-${new Date().toISOString().slice(0, 10)}.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  void exportBrandedPdf({
                    title: 'Security & Configuration Audit Report',
                    subtitle: `Admin Audit Trail (${auditLogs.length} entries)`,
                    columns: ['Timestamp', 'Actor', 'Action', 'Entity', 'Summary'],
                    rows: auditLogs.slice(0, 150).map((a) => [
                      new Date(a.created_at).toLocaleString(),
                      `${a.actor_name} (${a.actor_role})`,
                      a.action,
                      a.entity_type,
                      JSON.stringify(a.details || {}).slice(0, 80),
                    ]),
                    filename: `NGZ-Security-Audit-Report-${new Date().toISOString().slice(0, 10)}.pdf`,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-xs font-bold cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Export PDF
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Entity</th>
                <th className="py-2.5 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 text-slate-500">{new Date(a.created_at).toLocaleString()}</td>
                  <td className="py-2.5 px-4 font-semibold">{a.actor_name} ({a.actor_role})</td>
                  <td className="py-2.5 px-4 font-bold text-slate-900">{a.action}</td>
                  <td className="py-2.5 px-4">{a.entity_type}</td>
                  <td className="py-2.5 px-4 text-slate-500 font-mono">{JSON.stringify(a.details)}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Audit entries appear here for every live approval, rate edit, and user permission update.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* CREATE STAFF MODAL */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative z-10 pointer-events-auto bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex justify-between items-center sticky top-0 z-10">
              <h3 className="font-bold">Create Staff User Account</h3>
              <button type="button" disabled={creatingUser} onClick={() => setShowCreateUser(false)}><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateUser} autoComplete="off" className="p-5 space-y-3 text-sm">
              {createUserError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                  {createUserError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input ref={createNameInputRef} autoFocus autoComplete="off" required placeholder="Full Name *" value={userForm.full_name} onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-900" />
                <input autoComplete="off" placeholder="Mobile Number (for NAC / SMS)" value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-900" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input autoComplete="off" required type="email" placeholder="Work Email *" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-900" />
                <input autoComplete="new-password" required type="password" minLength={6} placeholder="Temp Password *" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-900" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value as RoleType })} className="rounded-xl border border-slate-200 px-3 py-2">
                  <option value="bdo">BDO</option>
                  <option value="branch_manager">Branch Manager (BDM)</option>
                  <option value="regional_manager">Regional Manager (RM)</option>
                  <option value="zonal_manager">Zonal Manager (ZM)</option>
                  <option value="management">Management</option>
                  <option value="finance">Finance</option>
                  <option value="hr">HR</option>
                  <option value="super_admin">Super Admin</option>
                </select>
                <input type="number" step="0.1" placeholder="Custom Commission % (optional)" value={userForm.commission_rate_override} onChange={(e) => setUserForm({ ...userForm, commission_rate_override: e.target.value })} className="rounded-xl border border-slate-200 px-3 py-2" />
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <select value={userForm.zone_id} onChange={(e) => setUserForm({ ...userForm, zone_id: e.target.value })} className="rounded-xl border border-slate-200 px-2 py-2">
                  <option value="">Zone (optional)</option>
                  {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
                <select value={userForm.region_id} onChange={(e) => setUserForm({ ...userForm, region_id: e.target.value })} className="rounded-xl border border-slate-200 px-2 py-2">
                  <option value="">Region / (Z Direct)</option>
                  {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                <select value={userForm.branch_id} onChange={(e) => setUserForm({ ...userForm, branch_id: e.target.value })} className="rounded-xl border border-slate-200 px-2 py-2">
                  <option value="">Branch (optional)</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <select value={userForm.reports_to_id} onChange={(e) => setUserForm({ ...userForm, reports_to_id: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs">
                <option value="">Reports To (optional — select BDM, RM, or ZM for Z Direct)</option>
                {users
                  .filter((u) => u.role === 'branch_manager' || u.role === 'regional_manager' || u.role === 'zonal_manager')
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.role === 'branch_manager' ? 'BDM' : u.role === 'regional_manager' ? 'RM' : 'ZM — Z Direct'})
                    </option>
                  ))}
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={creatingUser} onClick={() => setShowCreateUser(false)} className="px-4 py-2 rounded-xl border border-slate-200 font-semibold disabled:opacity-50">Cancel</button>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 font-bold text-white cursor-pointer"
                >
                  {creatingUser ? 'Creating User...' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GRANULAR USER PERMISSIONS MODAL */}
      {permUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="px-6 py-4 bg-[#0D4A1F] text-white flex justify-between items-center sticky top-0 z-10">
              <div>
                <h3 className="font-bold">User-Wise Permissions, Password Reset &amp; Assignment</h3>
                <p className="text-xs text-[#C4E344]">{permUser.full_name} ({ROLE_LABELS[permUser.role]})</p>
              </div>
              <button type="button" disabled={savingPerms} onClick={() => setPermUser(null)}><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-5">
              {permModalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                  {permModalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Role</span>
                  <select
                    value={editRoleDraft}
                    onChange={(e) => {
                      const nextRole = e.target.value as RoleType;
                      setEditRoleDraft(nextRole);
                      setPermDraft(
                        resolveEffectivePermissions({ ...permUser, role: nextRole, custom_permissions: null }, roleTemplates)
                      );
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="bdo">BDO</option>
                    <option value="branch_manager">Branch Manager (BDM)</option>
                    <option value="regional_manager">Regional Manager (RM)</option>
                    <option value="zonal_manager">Zonal Manager (ZM)</option>
                    <option value="management">Management</option>
                    <option value="finance">Finance</option>
                    <option value="hr">HR</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Mobile Number</span>
                  <input value={editPhoneDraft} onChange={(e) => setEditPhoneDraft(e.target.value)} placeholder="077..." className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2" />
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Reports To (BDM / RM / ZM Direct)</span>
                  <select value={editReportsToDraft} onChange={(e) => setEditReportsToDraft(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                    <option value="">Auto by Branch / Region</option>
                    {users
                      .filter((u) => u.id !== permUser.id && (u.role === 'branch_manager' || u.role === 'regional_manager' || u.role === 'zonal_manager'))
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} ({u.role === 'branch_manager' ? 'BDM' : u.role === 'regional_manager' ? 'RM' : 'ZM — Z Direct'})
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Zone</span>
                  <select value={editZoneDraft} onChange={(e) => setEditZoneDraft(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                    <option value="">None / National</option>
                    {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Region (blank = Z Direct if Zone set)</span>
                  <select value={editRegionDraft} onChange={(e) => setEditRegionDraft(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                    <option value="">None / ( Z Direct )</option>
                    {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
                <label>
                  <span className="text-slate-500 font-semibold block mb-1">Branch</span>
                  <select value={editBranchDraft} onChange={(e) => setEditBranchDraft(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                    <option value="">None</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="text-xs font-bold text-slate-700">Commission Rate Override (%)</div>
                  <div className="text-[11px] text-slate-500 mb-1.5">Leave blank for default</div>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="e.g. 10.5"
                    value={overrideRateDraft}
                    onChange={(e) => setOverrideRateDraft(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-700">Monthly Investment Target (Rs.)</div>
                  <div className="text-[11px] text-slate-500 mb-1.5">Used on Heatmap &amp; KPIs</div>
                  <input
                    type="number"
                    value={editTargetDraft}
                    onChange={(e) => setEditTargetDraft(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-700">Reset / New Password</div>
                  <div className="text-[11px] text-slate-500 mb-1.5">Optional (min 6 chars)</div>
                  <input
                    type="password"
                    minLength={6}
                    placeholder="Leave blank to keep current"
                    value={editNewPasswordDraft}
                    onChange={(e) => setEditNewPasswordDraft(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-[11.5px] text-emerald-900 font-medium">
                Toggle any module or approval action below (including Final Admin Approval, Salary Sheets, Accounting, Projects, or Reports) for this user.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(Object.keys(permDraft) as Array<keyof PermissionMatrix>).map((mod) => (
                  <div
                    key={mod}
                    className="p-3.5 rounded-xl border border-slate-200 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-900">
                        {mod.replace(/_/g, ' ')}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.keys(permDraft[mod]).map((act) => {
                        const modObj = permDraft[mod] as Record<string, boolean>;
                        const enabled = Boolean(modObj[act]);
                        return (
                          <button
                            key={act}
                            type="button"
                            onClick={() =>
                              setPermDraft((prev) => ({
                                ...prev,
                                [mod]: {
                                  ...(prev[mod] as Record<string, boolean>),
                                  [act]: !enabled,
                                },
                              }))
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                              enabled
                                ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            {enabled && <Check className="w-3 h-3" />} {act.replace(/_/g, ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={savingPerms} onClick={() => setPermUser(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold disabled:opacity-50">Cancel</button>
                <button
                  type="button"
                  disabled={savingPerms}
                  onClick={saveUserPermissions}
                  className="px-5 py-2 rounded-xl bg-[#0D4A1F] text-[#C4E344] text-sm font-bold cursor-pointer disabled:opacity-60"
                >
                  {savingPerms ? 'Saving...' : 'Save User Permissions'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
