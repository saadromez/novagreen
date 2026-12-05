'use client';

import React, { useMemo, useState } from 'react';
import {
  SRI_LANKA_DISTRICTS,
  DISTRICT_BY_CODE,
  formatLKR,
  Zone,
  Region,
  Branch,
} from '@novagreen/shared';
import { useApp } from '@/components/AppProvider';
import { getSupabaseBrowser } from '@/lib/supabase';
import {
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
  MapPin,
  Building2,
  Layers,
  Search,
  X,
  AlertTriangle,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';

const PRESET_COLORS = [
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#EF4444',
  '#6366F1',
];

type EditModalState =
  | {
      type: 'zone';
      id: string;
      name: string;
      code: string;
      color: string;
      monthly_target: number;
      assigned_districts: string[];
      description: string;
      manager_id: string;
      is_active: boolean;
    }
  | {
      type: 'region';
      id: string;
      zone_id: string;
      name: string;
      code: string;
      color: string;
      monthly_target: number;
      assigned_districts: string[];
      description: string;
      manager_id: string;
      is_active: boolean;
    }
  | {
      type: 'branch';
      id: string;
      region_id: string;
      name: string;
      code: string;
      address: string;
      district_code: string;
      latitude: number;
      longitude: number;
      phone: string;
      monthly_target: number;
      manager_id: string;
      is_active: boolean;
    };

interface DeleteConfirmState {
  type: 'zone' | 'region' | 'branch';
  id: string;
  name: string;
  code: string;
  cascadeSummary: string;
}

export function TerritoryDirectoryPanel() {
  const { zones, regions, branches, users, currentUser, refreshAll } = useApp();

  const [search, setSearch] = useState('');
  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({});
  const [expandedRegions, setExpandedRegions] = useState<Record<string, boolean>>({});
  const [editModal, setEditModal] = useState<EditModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteConfirmState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const coveredDistrictCodes = useMemo(() => {
    const s = new Set<string>();
    for (const z of zones) {
      for (const c of z.assigned_districts) s.add(c);
    }
    return s;
  }, [zones]);

  // District -> owning Zone map (used to warn on overlap while editing)
  const districtOwnerByCode = useMemo(() => {
    const map: Record<string, Zone> = {};
    for (const z of zones) {
      for (const c of z.assigned_districts) {
        if (!map[c]) map[c] = z;
      }
    }
    return map;
  }, [zones]);

  const userNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const u of users) map[u.id] = u.full_name;
    return map;
  }, [users]);

  const isZoneExpanded = (zoneId: string) =>
    expandedZones[zoneId] === undefined ? true : expandedZones[zoneId];

  const isRegionExpanded = (regionId: string) =>
    expandedRegions[regionId] === undefined ? true : expandedRegions[regionId];

  const setAllExpanded = (open: boolean) => {
    const zState: Record<string, boolean> = {};
    zones.forEach((z) => {
      zState[z.id] = open;
    });
    const rState: Record<string, boolean> = {};
    regions.forEach((r) => {
      rState[r.id] = open;
    });
    setExpandedZones(zState);
    setExpandedRegions(rState);
  };

  const normalizedQuery = search.trim().toLowerCase();

  const filteredZones = useMemo(() => {
    if (!normalizedQuery) return zones;
    return zones.filter((z) => {
      const zRegions = regions.filter((r) => r.zone_id === z.id);
      const zRegIds = new Set(zRegions.map((r) => r.id));
      const zBranches = branches.filter((b) => zRegIds.has(b.region_id));

      const matchZone =
        z.name.toLowerCase().includes(normalizedQuery) ||
        z.code.toLowerCase().includes(normalizedQuery) ||
        z.assigned_districts.some((c) =>
          (DISTRICT_BY_CODE[c]?.name || c).toLowerCase().includes(normalizedQuery)
        );
      const matchRegion = zRegions.some(
        (r) =>
          r.name.toLowerCase().includes(normalizedQuery) ||
          r.code.toLowerCase().includes(normalizedQuery)
      );
      const matchBranch = zBranches.some(
        (b) =>
          b.name.toLowerCase().includes(normalizedQuery) ||
          b.code.toLowerCase().includes(normalizedQuery) ||
          (b.address || '').toLowerCase().includes(normalizedQuery)
      );

      return matchZone || matchRegion || matchBranch;
    });
  }, [zones, regions, branches, normalizedQuery]);

  const toggleEditDistrict = (code: string) => {
    if (!editModal || editModal.type === 'branch') return;
    const exists = editModal.assigned_districts.includes(code);
    setEditModal({
      ...editModal,
      assigned_districts: exists
        ? editModal.assigned_districts.filter((c) => c !== code)
        : [...editModal.assigned_districts, code],
    });
  };

  const logAudit = async (action: string, entity_type: string, entity_id: string, details: Record<string, unknown>) => {
    try {
      const sb = getSupabaseBrowser();
      await sb.from('audit_logs').insert({
        actor_id: currentUser?.id || null,
        actor_name: currentUser?.full_name || 'Administrator',
        actor_role: currentUser?.role || 'super_admin',
        action,
        entity_type,
        entity_id,
        details,
      });
    } catch {
      // Audit insert should never block primary mutation
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    setBusy(true);
    setFeedback(null);

    try {
      const sb = getSupabaseBrowser();
      if (editModal.type === 'zone') {
        const { error } = await sb
          .from('zones')
          .update({
            name: editModal.name.trim(),
            code: editModal.code.trim().toUpperCase(),
            color: editModal.color,
            monthly_target: Number(editModal.monthly_target) || 0,
            assigned_districts: editModal.assigned_districts,
            description: editModal.description.trim() || null,
            manager_id: editModal.manager_id || null,
            is_active: editModal.is_active,
          })
          .eq('id', editModal.id);
        if (error) throw error;
        await logAudit('UPDATE_ZONE', 'zone', editModal.id, { name: editModal.name, code: editModal.code });
        setFeedback({ kind: 'ok', text: `Zone "${editModal.name}" updated.` });
      } else if (editModal.type === 'region') {
        const { error } = await sb
          .from('regions')
          .update({
            zone_id: editModal.zone_id,
            name: editModal.name.trim(),
            code: editModal.code.trim().toUpperCase(),
            color: editModal.color,
            monthly_target: Number(editModal.monthly_target) || 0,
            assigned_districts: editModal.assigned_districts,
            description: editModal.description.trim() || null,
            manager_id: editModal.manager_id || null,
            is_active: editModal.is_active,
          })
          .eq('id', editModal.id);
        if (error) throw error;
        await logAudit('UPDATE_REGION', 'region', editModal.id, { name: editModal.name, code: editModal.code });
        setFeedback({ kind: 'ok', text: `Region "${editModal.name}" updated.` });
      } else {
        const { error } = await sb
          .from('branches')
          .update({
            region_id: editModal.region_id,
            name: editModal.name.trim(),
            code: editModal.code.trim().toUpperCase(),
            address: editModal.address.trim() || null,
            district_code: editModal.district_code || null,
            latitude: Number(editModal.latitude),
            longitude: Number(editModal.longitude),
            phone: editModal.phone.trim() || null,
            monthly_target: Number(editModal.monthly_target) || 0,
            manager_id: editModal.manager_id || null,
            is_active: editModal.is_active,
          })
          .eq('id', editModal.id);
        if (error) throw error;
        await logAudit('UPDATE_BRANCH', 'branch', editModal.id, { name: editModal.name, code: editModal.code });
        setFeedback({ kind: 'ok', text: `Branch "${editModal.name}" updated.` });
      }

      setEditModal(null);
      await refreshAll();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to save changes.';
      setFeedback({ kind: 'err', text: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setFeedback(null);

    try {
      const sb = getSupabaseBrowser();
      const table =
        deleteTarget.type === 'zone'
          ? 'zones'
          : deleteTarget.type === 'region'
          ? 'regions'
          : 'branches';

      const { error } = await sb.from(table).delete().eq('id', deleteTarget.id);
      if (error) throw error;

      await logAudit(`DELETE_${deleteTarget.type.toUpperCase()}`, deleteTarget.type, deleteTarget.id, {
        name: deleteTarget.name,
        code: deleteTarget.code,
      });
      setFeedback({ kind: 'ok', text: `${deleteTarget.type.toUpperCase()} "${deleteTarget.name}" removed.` });
      setDeleteTarget(null);
      await refreshAll();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to delete record (it may be referenced by active proposals or accounts).';
      setFeedback({ kind: 'err', text: msg });
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const openZoneDelete = (z: Zone) => {
    const zRegs = regions.filter((r) => r.zone_id === z.id);
    const zRegIds = new Set(zRegs.map((r) => r.id));
    const zBrs = branches.filter((b) => zRegIds.has(b.region_id));
    setDeleteTarget({
      type: 'zone',
      id: z.id,
      name: z.name,
      code: z.code,
      cascadeSummary:
        zRegs.length > 0 || zBrs.length > 0
          ? `This will also permanently remove ${zRegs.length} nested Region(s) and ${zBrs.length} Branch(es).`
          : 'No child regions or branches inside this zone.',
    });
  };

  const openRegionDelete = (r: Region) => {
    const rBrs = branches.filter((b) => b.region_id === r.id);
    setDeleteTarget({
      type: 'region',
      id: r.id,
      name: r.name,
      code: r.code,
      cascadeSummary:
        rBrs.length > 0
          ? `This will also permanently remove ${rBrs.length} Branch(es) inside this region.`
          : 'No child branches inside this region.',
    });
  };

  const openBranchDelete = (b: Branch) => {
    setDeleteTarget({
      type: 'branch',
      id: b.id,
      name: b.name,
      code: b.code,
      cascadeSummary: 'Existing staff or proposal records referencing this branch will retain their ID history or prevent deletion if locked.',
    });
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
      {/* Directory Header */}
      <div className="px-6 py-5 bg-[#0D4A1F] text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-[#C4E344]" />
            <h3 className="text-base font-bold">Created Sri Lanka Territory Directory</h3>
            <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#C4E344] text-xs font-semibold">
              {coveredDistrictCodes.size} / 25 Districts Mapped
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Inspect, edit, reassign managers or districts, and delete existing Zones, Regions, and plotted Branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search zone, region, branch..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#C4E344] w-56"
            />
          </div>
          <button
            type="button"
            onClick={() => setAllExpanded(true)}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => setAllExpanded(false)}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            Collapse All
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-6 py-3 text-xs font-semibold flex items-center justify-between border-b ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            )}
            {feedback.text}
          </span>
          <button onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
        <div className="bg-slate-50 px-5 py-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Active Zones</div>
          <div className="text-lg font-extrabold text-slate-900">{zones.length}</div>
        </div>
        <div className="bg-slate-50 px-5 py-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Active Regions</div>
          <div className="text-lg font-extrabold text-slate-900">{regions.length}</div>
        </div>
        <div className="bg-slate-50 px-5 py-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Plotted Branches</div>
          <div className="text-lg font-extrabold text-slate-900">{branches.length}</div>
        </div>
        <div className="bg-slate-50 px-5 py-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Open Unassigned Districts</div>
          <div className="text-lg font-extrabold text-slate-900">{Math.max(0, 25 - coveredDistrictCodes.size)}</div>
        </div>
      </div>

      {/* Hierarchical Tree Content */}
      <div className="p-6 space-y-4">
        {filteredZones.length === 0 ? (
          <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl">
            <Layers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-bold text-slate-700">
              {zones.length === 0 ? 'No Zones Created Yet' : 'No Matching Territories Found'}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {zones.length === 0
                ? 'Use Form 1 above to create your first Sri Lanka Zone and assign districts.'
                : 'Try adjusting your search query.'}
            </p>
          </div>
        ) : (
          filteredZones.map((zone) => {
            const zRegions = regions.filter((r) => r.zone_id === zone.id);
            const zRegIds = new Set(zRegions.map((r) => r.id));
            const zBranches = branches.filter((b) => zRegIds.has(b.region_id));
            const openZone = isZoneExpanded(zone.id);

            return (
              <div
                key={zone.id}
                className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50/40"
              >
                {/* Zone Header Row */}
                <div className="p-4 bg-white flex flex-wrap items-center justify-between gap-4 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedZones((prev) => ({ ...prev, [zone.id]: !openZone }))
                      }
                      className="mt-0.5 w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                    >
                      {openZone ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-3.5 h-3.5 rounded-full ring-2 ring-white shadow-xs"
                          style={{ backgroundColor: zone.color }}
                        />
                        <h4 className="font-extrabold text-slate-900 text-sm">{zone.name}</h4>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono text-[11px] font-semibold text-slate-600">
                          {zone.code}
                        </span>
                        {!zone.is_active && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                            Inactive
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
                        <span>Target: <strong className="text-slate-800">{formatLKR(zone.monthly_target, true)}</strong></span>
                        <span>• {zRegions.length} Region(s)</span>
                        <span>• {zBranches.length} Branch(es)</span>
                        {zone.manager_id && userNameById[zone.manager_id] && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <UserCheck className="w-3.5 h-3.5" /> {userNameById[zone.manager_id]}
                          </span>
                        )}
                      </div>

                      {/* Zone Districts Pills */}
                      <div className="flex flex-wrap gap-1 mt-2">
                        {zone.assigned_districts.length > 0 ? (
                          zone.assigned_districts.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                            >
                              {DISTRICT_BY_CODE[code]?.name || code}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] italic text-amber-600">No districts assigned yet</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Zone Actions */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditModal({
                          type: 'zone',
                          id: zone.id,
                          name: zone.name,
                          code: zone.code,
                          color: zone.color || '#10B981',
                          monthly_target: Number(zone.monthly_target || 0),
                          assigned_districts: [...(zone.assigned_districts || [])],
                          description: zone.description || '',
                          manager_id: zone.manager_id || '',
                          is_active: zone.is_active,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-[#0D4A1F] hover:text-[#C4E344] text-slate-700 text-xs font-semibold transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit Zone
                    </button>
                    <button
                      type="button"
                      onClick={() => openZoneDelete(zone)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 text-xs font-semibold transition cursor-pointer"
                      title="Delete Zone"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Nested Regions */}
                {openZone && (
                  <div className="p-4 pl-8 md:pl-12 space-y-3">
                    {zRegions.length === 0 ? (
                      <div className="text-xs text-slate-400 italic py-2">
                        No Regions assigned under {zone.name} yet.
                      </div>
                    ) : (
                      zRegions.map((region) => {
                        const rBranches = branches.filter((b) => b.region_id === region.id);
                        const openRegion = isRegionExpanded(region.id);

                        return (
                          <div
                            key={region.id}
                            className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                          >
                            <div className="p-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60">
                              <div className="flex items-start gap-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedRegions((prev) => ({
                                      ...prev,
                                      [region.id]: !openRegion,
                                    }))
                                  }
                                  className="mt-0.5 w-6 h-6 rounded-md bg-white border border-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
                                >
                                  {openRegion ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className="w-2.5 h-2.5 rounded-full"
                                      style={{ backgroundColor: region.color || zone.color }}
                                    />
                                    <span className="font-bold text-slate-900 text-xs">{region.name}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-500">
                                      {region.code}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                                    <span>Target: <strong>{formatLKR(region.monthly_target, true)}</strong></span>
                                    <span>• {rBranches.length} Branch(es)</span>
                                    <span>
                                      • {region.assigned_districts.map((c) => DISTRICT_BY_CODE[c]?.name || c).join(', ') || 'No districts'}
                                    </span>
                                    {region.manager_id && userNameById[region.manager_id] && (
                                      <span className="text-emerald-700 font-medium">
                                        • Lead: {userNameById[region.manager_id]}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditModal({
                                      type: 'region',
                                      id: region.id,
                                      zone_id: region.zone_id,
                                      name: region.name,
                                      code: region.code,
                                      color: region.color || zone.color || '#3B82F6',
                                      monthly_target: Number(region.monthly_target || 0),
                                      assigned_districts: [...(region.assigned_districts || [])],
                                      description: region.description || '',
                                      manager_id: region.manager_id || '',
                                      is_active: region.is_active,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-[#0D4A1F] hover:text-[#C4E344] text-slate-700 text-[11px] font-semibold transition cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" /> Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openRegionDelete(region)}
                                  className="inline-flex items-center px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 text-[11px] font-semibold transition cursor-pointer"
                                  title="Delete Region"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {/* Nested Branches */}
                            {openRegion && (
                              <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                {rBranches.length === 0 ? (
                                  <div className="col-span-full text-[11px] text-slate-400 italic py-1 px-2">
                                    No branches plotted under this region yet.
                                  </div>
                                ) : (
                                  rBranches.map((branch) => (
                                    <div
                                      key={branch.id}
                                      className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/70 flex items-start justify-between gap-2"
                                    >
                                      <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                          <span className="font-bold text-xs text-slate-900">{branch.name}</span>
                                          <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] text-slate-500">
                                            {branch.code}
                                          </span>
                                        </div>
                                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                          {DISTRICT_BY_CODE[branch.district_code || '']?.name || branch.district_code || 'Sri Lanka'}
                                          {branch.address ? ` — ${branch.address}` : ''}
                                        </div>
                                        <div className="text-[10px] font-mono text-slate-400">
                                          GPS: {Number(branch.latitude).toFixed(4)}, {Number(branch.longitude).toFixed(4)} • Target{' '}
                                          {formatLKR(branch.monthly_target, true)}
                                        </div>
                                        {branch.manager_id && userNameById[branch.manager_id] && (
                                          <div className="text-[11px] text-emerald-700 font-medium">
                                            BM: {userNameById[branch.manager_id]}
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEditModal({
                                              type: 'branch',
                                              id: branch.id,
                                              region_id: branch.region_id,
                                              name: branch.name,
                                              code: branch.code,
                                              address: branch.address || '',
                                              district_code: branch.district_code || 'LK-11',
                                              latitude: Number(branch.latitude),
                                              longitude: Number(branch.longitude),
                                              phone: branch.phone || '',
                                              monthly_target: Number(branch.monthly_target || 0),
                                              manager_id: branch.manager_id || '',
                                              is_active: branch.is_active,
                                            })
                                          }
                                          className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-[#0D4A1F] hover:text-[#C4E344] text-slate-600 transition cursor-pointer"
                                          title="Edit Branch"
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openBranchDelete(branch)}
                                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 transition cursor-pointer"
                                          title="Delete Branch"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* EDIT TERRITORY MODAL */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 bg-[#0D4A1F] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm uppercase tracking-wide">
                  Edit {editModal.type === 'zone' ? 'Zone' : editModal.type === 'region' ? 'Region' : 'Branch'}
                </h3>
                <p className="text-xs text-slate-400">{editModal.name} ({editModal.code})</p>
              </div>
              <button onClick={() => setEditModal(null)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4 overflow-y-auto text-sm">
              {editModal.type === 'region' && (
                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Parent Zone</span>
                  <select
                    required
                    value={editModal.zone_id}
                    onChange={(e) => setEditModal({ ...editModal, zone_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name} ({z.code})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {editModal.type === 'branch' && (
                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Parent Region</span>
                  <select
                    required
                    value={editModal.region_id}
                    onChange={(e) => setEditModal({ ...editModal, region_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    {regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Name *</span>
                  <input
                    required
                    value={editModal.name}
                    onChange={(e) => setEditModal({ ...editModal, name: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Code *</span>
                  <input
                    required
                    value={editModal.code}
                    onChange={(e) => setEditModal({ ...editModal, code: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase"
                  />
                </label>
              </div>

              {(editModal.type === 'zone' || editModal.type === 'region') && (
                <div>
                  <span className="text-xs text-slate-500 font-semibold block mb-1.5">Territory Map Color</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {PRESET_COLORS.map((hex) => (
                      <button
                        type="button"
                        key={hex}
                        onClick={() => setEditModal({ ...editModal, color: hex })}
                        className={`w-7 h-7 rounded-full border-2 cursor-pointer transition ${
                          editModal.color.toLowerCase() === hex.toLowerCase()
                            ? 'border-slate-950 scale-110'
                            : 'border-white shadow'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                    <input
                      type="color"
                      value={editModal.color}
                      onChange={(e) => setEditModal({ ...editModal, color: e.target.value })}
                      className="w-8 h-8 rounded cursor-pointer border-0"
                    />
                  </div>
                </div>
              )}

              {editModal.type === 'branch' && (
                <>
                  <label className="block text-xs">
                    <span className="text-slate-500 font-semibold block mb-1">Street Address</span>
                    <input
                      value={editModal.address}
                      onChange={(e) => setEditModal({ ...editModal, address: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <label>
                      <span className="text-slate-500 font-semibold block mb-1">District</span>
                      <select
                        value={editModal.district_code}
                        onChange={(e) => {
                          const dist = DISTRICT_BY_CODE[e.target.value];
                          setEditModal({
                            ...editModal,
                            district_code: e.target.value,
                            latitude: dist?.centerLat || editModal.latitude,
                            longitude: dist?.centerLng || editModal.longitude,
                          });
                        }}
                        className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs"
                      >
                        {SRI_LANKA_DISTRICTS.map((d) => (
                          <option key={d.code} value={d.code}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className="text-slate-500 font-semibold block mb-1">Latitude</span>
                      <input
                        type="number"
                        step="0.0001"
                        value={editModal.latitude}
                        onChange={(e) => setEditModal({ ...editModal, latitude: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs"
                      />
                    </label>
                    <label>
                      <span className="text-slate-500 font-semibold block mb-1">Longitude</span>
                      <input
                        type="number"
                        step="0.0001"
                        value={editModal.longitude}
                        onChange={(e) => setEditModal({ ...editModal, longitude: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs"
                      />
                    </label>
                  </div>

                  <label className="block text-xs">
                    <span className="text-slate-500 font-semibold block mb-1">Branch Phone</span>
                    <input
                      value={editModal.phone}
                      onChange={(e) => setEditModal({ ...editModal, phone: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    />
                  </label>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Monthly Target (Rs.)</span>
                  <input
                    type="number"
                    value={editModal.monthly_target}
                    onChange={(e) =>
                      setEditModal({ ...editModal, monthly_target: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block text-xs">
                  <span className="text-slate-500 font-semibold block mb-1">Assigned Manager</span>
                  <select
                    value={editModal.manager_id}
                    onChange={(e) => setEditModal({ ...editModal, manager_id: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="">-- Unassigned --</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name} ({u.role})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {(editModal.type === 'zone' || editModal.type === 'region') && (
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-500 font-semibold">
                      Assigned Districts ({editModal.assigned_districts.length})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Amber dot = claimed by another Zone
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    {SRI_LANKA_DISTRICTS.map((d) => {
                      const selected = editModal.assigned_districts.includes(d.code);
                      const owner = districtOwnerByCode[d.code];
                      const claimedByOtherZone =
                        editModal.type === 'zone' && owner && owner.id !== editModal.id;
                      return (
                        <button
                          type="button"
                          key={d.code}
                          onClick={() => toggleEditDistrict(d.code)}
                          title={
                            claimedByOtherZone
                              ? `Currently assigned to ${owner.name}`
                              : d.province
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                            selected
                              ? 'bg-[#0D4A1F] text-[#C4E344]'
                              : claimedByOtherZone
                              ? 'bg-amber-50 border border-amber-200 text-amber-800'
                              : 'bg-white border border-slate-200 text-slate-600 hover:border-slate-400'
                          }`}
                        >
                          {claimedByOtherZone && !selected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                          )}
                          {d.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editModal.is_active}
                  onChange={(e) => setEditModal({ ...editModal, is_active: e.target.checked })}
                  className="rounded border-slate-300"
                />
                Active Territory
              </label>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertTriangle className="w-4 h-4" />
                Confirm Delete {deleteTarget.type.toUpperCase()}
              </div>
              <button onClick={() => setDeleteTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-sm">
              <p className="text-slate-700">
                Are you sure you want to delete{' '}
                <strong className="text-slate-950">{deleteTarget.name}</strong> ({deleteTarget.code})?
              </p>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {deleteTarget.cascadeSummary}
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Keep It
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
