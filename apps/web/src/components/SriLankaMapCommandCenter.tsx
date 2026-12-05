'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SRI_LANKA_DISTRICTS,
  DISTRICT_BY_CODE,
  MAP_VIEWBOX,
  latLngToSvg,
  formatLKR,
  buildNacMonthlyReport,
  classifyExpenseBucket,
  DistrictGeo,
  Zone,
  Region,
  Branch,
  UserProfile,
  Proposal,
  Expense,
  InvestmentPlan,
  Commission,
} from '@novagreen/shared';
import {
  MapPin,
  Layers,
  Flame,
  ChevronRight,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Users,
  TrendingUp,
  Target,
  AlertTriangle,
  Award,
  Wallet,
  BarChart3,
  Calendar,
  Crown,
  Home,
  Lightbulb,
  Droplets,
} from 'lucide-react';

interface SriLankaMapCommandCenterProps {
  zones: Zone[];
  regions: Region[];
  branches: Branch[];
  users: UserProfile[];
  proposals: Proposal[];
  expenses: Expense[];
  plans?: InvestmentPlan[];
  commissions?: Commission[];
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  initialZoneId?: string | null;
  initialRegionId?: string | null;
  initialBranchId?: string | null;
}

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEFAULT_VIEWBOX: ViewBoxRect = {
  x: -22,
  y: -16,
  w: MAP_VIEWBOX.width + 44,
  h: MAP_VIEWBOX.height + 32,
};

function computeDistrictsViewBox(districtCodes: string[]): ViewBoxRect {
  const matched = districtCodes
    .map((code) => DISTRICT_BY_CODE[code])
    .filter((d): d is DistrictGeo => Boolean(d));

  if (matched.length === 0) return DEFAULT_VIEWBOX;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const d of matched) {
    if (d.bbox.minX < minX) minX = d.bbox.minX;
    if (d.bbox.minY < minY) minY = d.bbox.minY;
    if (d.bbox.maxX > maxX) maxX = d.bbox.maxX;
    if (d.bbox.maxY > maxY) maxY = d.bbox.maxY;
  }

  const rawW = Math.max(maxX - minX, 95);
  const rawH = Math.max(maxY - minY, 150);
  const padX = Math.max(rawW * 0.25, 28);
  const padY = Math.max(rawH * 0.2, 32);

  // Maintain SVG natural aspect ratio so island never stretches oddly
  const targetRatio = DEFAULT_VIEWBOX.w / DEFAULT_VIEWBOX.h;
  let w = rawW + padX * 2;
  let h = rawH + padY * 2;
  const currentRatio = w / h;

  if (currentRatio > targetRatio) {
    h = w / targetRatio;
  } else {
    w = h * targetRatio;
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  return {
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
  };
}

function getHeatColor(ratio: number): string {
  if (ratio <= 0) return '#123324';
  if (ratio < 0.25) return '#0F5132';
  if (ratio < 0.5) return '#15803D';
  if (ratio < 0.85) return '#22C55E';
  return '#C4E344';
}

function getProfitColor(netProfit: number, maxProfit: number): string {
  if (netProfit < 0) return '#991B1B';
  if (netProfit === 0 || maxProfit <= 0) return '#123324';
  const ratio = netProfit / maxProfit;
  if (ratio < 0.25) return '#047857';
  if (ratio < 0.65) return '#16A34A';
  return '#C4E344';
}

function formatMapMonthLabel(ym: string): string {
  if (ym === 'ALL') return 'All Months';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Math.max(0, Number(m) - 1), 1);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function SriLankaMapCommandCenter({
  zones,
  regions,
  branches,
  users,
  proposals,
  expenses,
  plans = [],
  commissions = [],
  selectedMonth: controlledMonth,
  onMonthChange,
  initialZoneId = null,
  initialRegionId = null,
  initialBranchId = null,
}: SriLankaMapCommandCenterProps) {
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(initialZoneId);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(initialRegionId);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(initialBranchId);
  const [hoveredDistrictCode, setHoveredDistrictCode] = useState<string | null>(null);
  const [hoveredBranchId, setHoveredBranchId] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<'zones' | 'heatmap' | 'profitability'>('zones');
  const [internalMonth, setInternalMonth] = useState<string>('ALL');
  const [manualZoomScale, setManualZoomScale] = useState<number>(1);
  const [animatedBox, setAnimatedBox] = useState<ViewBoxRect>(DEFAULT_VIEWBOX);

  const activeMonth = controlledMonth ?? internalMonth;
  const monthDisplayLabel = formatMapMonthLabel(activeMonth);
  const handleMonthChange = (m: string) => {
    setInternalMonth(m);
    if (onMonthChange) onMonthChange(m);
  };

  const animRef = useRef<number | null>(null);
  const currentBoxRef = useRef<ViewBoxRect>(DEFAULT_VIEWBOX);

  // Sync role-restricted scope props if changed
  useEffect(() => {
    setSelectedZoneId(initialZoneId);
    setSelectedRegionId(initialRegionId);
    setSelectedBranchId(initialBranchId);
  }, [initialZoneId, initialRegionId, initialBranchId]);

  const activeZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) || null,
    [zones, selectedZoneId]
  );
  const activeRegion = useMemo(
    () => regions.find((r) => r.id === selectedRegionId) || null,
    [regions, selectedRegionId]
  );
  const activeBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  // Target viewBox from drill-down state + manual zoom multiplier
  const targetViewBox = useMemo<ViewBoxRect>(() => {
    let base = DEFAULT_VIEWBOX;

    if (activeBranch) {
      const pt = latLngToSvg(activeBranch.latitude, activeBranch.longitude);
      const dist = activeBranch.district_code ? DISTRICT_BY_CODE[activeBranch.district_code] : null;
      if (dist) {
        base = computeDistrictsViewBox([dist.code]);
      } else {
        const w = 135;
        const h = w * (DEFAULT_VIEWBOX.h / DEFAULT_VIEWBOX.w);
        base = { x: pt.x - w / 2, y: pt.y - h / 2, w, h };
      }
    } else if (activeRegion) {
      const regionBranchDists = branches
        .filter((b) => b.region_id === activeRegion.id && b.district_code)
        .map((b) => b.district_code as string);
      const codes =
        activeRegion.assigned_districts.length > 0
          ? activeRegion.assigned_districts
          : regionBranchDists;
      base = computeDistrictsViewBox(codes);
    } else if (activeZone) {
      const zoneRegions = regions.filter((r) => r.zone_id === activeZone.id);
      const regionDists = zoneRegions.flatMap((r) => r.assigned_districts);
      const combined = Array.from(new Set([...activeZone.assigned_districts, ...regionDists]));
      base = computeDistrictsViewBox(combined);
    }

    if (manualZoomScale === 1) return base;

    const cx = base.x + base.w / 2;
    const cy = base.y + base.h / 2;
    const w = base.w / manualZoomScale;
    const h = base.h / manualZoomScale;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }, [activeBranch, activeRegion, activeZone, branches, regions, manualZoomScale]);

  // Smoothly interpolate SVG viewBox transitions
  useEffect(() => {
    if (animRef.current) cancelAnimationFrame(animRef.current);

    const start = { ...currentBoxRef.current };
    const end = targetViewBox;
    const startTime = performance.now();
    const duration = 380;

    const tick = (now: number) => {
      const elapsed = Math.min((now - startTime) / duration, 1);
      const ease = 1 - Math.pow(1 - elapsed, 3);
      const next: ViewBoxRect = {
        x: start.x + (end.x - start.x) * ease,
        y: start.y + (end.y - start.y) * ease,
        w: start.w + (end.w - start.w) * ease,
        h: start.h + (end.h - start.h) * ease,
      };
      currentBoxRef.current = next;
      setAnimatedBox(next);
      if (elapsed < 1) {
        animRef.current = requestAnimationFrame(tick);
      }
    };

    animRef.current = requestAnimationFrame(tick);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [targetViewBox]);

  // Monthly NAC Analytic Engine
  const nacReport = useMemo(
    () =>
      buildNacMonthlyReport({
        selectedMonth: activeMonth,
        zones,
        regions,
        branches,
        users,
        plans,
        proposals,
        commissions,
        expenses,
      }),
    [activeMonth, zones, regions, branches, users, plans, proposals, commissions, expenses]
  );

  const nacBranchById = useMemo(
    () => Object.fromEntries(nacReport.branches.map((b) => [b.id, b])),
    [nacReport.branches]
  );
  const nacRegionById = useMemo(
    () => Object.fromEntries(nacReport.regions.map((r) => [r.id, r])),
    [nacReport.regions]
  );
  const nacZoneById = useMemo(
    () => Object.fromEntries(nacReport.zones.map((z) => [z.id, z])),
    [nacReport.zones]
  );

  const matchMonth = (d?: string | null) =>
    activeMonth === 'ALL' ? true : Boolean(d && d.slice(0, 7) === activeMonth);

  // Financial & branch lookup maps filtered by activeMonth
  const approvedProposals = useMemo(
    () => proposals.filter((p) => p.status === 'approved' && matchMonth(p.start_date)),
    [proposals, activeMonth]
  );

  const pendingProposals = useMemo(
    () =>
      proposals.filter(
        (p) =>
          ['pending_branch', 'pending_region', 'pending_zone', 'pending_admin'].includes(p.status) &&
          matchMonth(p.start_date)
      ),
    [proposals, activeMonth]
  );

  const monthApprovedExpenses = useMemo(
    () => expenses.filter((e) => e.status === 'approved' && matchMonth(e.expense_date)),
    [expenses, activeMonth]
  );

  const districtStats = useMemo(() => {
    const map: Record<
      string,
      {
        zone: Zone | null;
        region: Region | null;
        branches: Branch[];
        collected: number;
        costs: number;
        netProfit: number;
        pending: number;
        target: number;
      }
    > = {};

    for (const d of SRI_LANKA_DISTRICTS) {
      const zone = zones.find((z) => z.assigned_districts.includes(d.code)) || null;
      const region = regions.find((r) => r.assigned_districts.includes(d.code)) || null;
      const distBranches = branches.filter((b) => b.district_code === d.code);
      const branchIds = new Set(distBranches.map((b) => b.id));

      const collected = approvedProposals
        .filter((p) => (p.branch_id ? branchIds.has(p.branch_id) : false))
        .reduce((s, p) => s + Number(p.principal_amount), 0);

      const propIds = new Set(
        approvedProposals
          .filter((p) => (p.branch_id ? branchIds.has(p.branch_id) : false))
          .map((p) => p.id)
      );
      const commSum = commissions
        .filter((c) => propIds.has(c.proposal_id))
        .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
      const expSum = monthApprovedExpenses
        .filter((e) => (e.branch_id ? branchIds.has(e.branch_id) : false))
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      const costs = expSum + commSum;
      const netProfit = collected - costs;

      const pending = pendingProposals
        .filter((p) => (p.branch_id ? branchIds.has(p.branch_id) : false))
        .reduce((s, p) => s + Number(p.principal_amount), 0);

      const branchTargets = distBranches.reduce((s, b) => s + Number(b.monthly_target || 0), 0);
      const target = branchTargets || Number(region?.monthly_target || 0);

      map[d.code] = { zone, region, branches: distBranches, collected, costs, netProfit, pending, target };
    }
    return map;
  }, [zones, regions, branches, approvedProposals, pendingProposals, monthApprovedExpenses, commissions]);

  const maxDistrictCollected = useMemo(() => {
    const vals = Object.values(districtStats).map((s) => s.collected);
    return Math.max(...vals, 1);
  }, [districtStats]);

  const maxDistrictProfit = useMemo(() => {
    const vals = Object.values(districtStats).map((s) => Math.max(0, s.netProfit));
    return Math.max(...vals, 1);
  }, [districtStats]);

  // Scoped proposals, itemized NAC expenses, branches, and target metrics for the Right Telemetry Panel
  const scopedData = useMemo(() => {
    let label = 'All Island — Sri Lanka National';
    let subLabel = `${zones.length} Zones · ${regions.length} Regions · ${branches.length} Branches`;
    let code = 'LK-NAT';
    let target = zones.reduce((s, z) => s + Number(z.monthly_target || 0), 0);
    let accentColor = '#22C55E';
    let manager: UserProfile | null =
      users.find((u) => u.role === 'super_admin') || null;
    let scopedBranches = branches;
    let scopedProposals = approvedProposals;
    let scopedPending = pendingProposals;

    if (activeBranch) {
      label = activeBranch.name;
      code = activeBranch.code;
      subLabel = activeBranch.address || 'Branch Office';
      target = Number(activeBranch.monthly_target || 0);
      accentColor = activeZone?.color || activeRegion?.color || '#22C55E';
      manager =
        users.find((u) => u.id === activeBranch.manager_id) ||
        users.find((u) => u.branch_id === activeBranch.id && u.role === 'branch_manager') ||
        null;
      scopedBranches = [activeBranch];
      scopedProposals = approvedProposals.filter((p) => p.branch_id === activeBranch.id);
      scopedPending = pendingProposals.filter((p) => p.branch_id === activeBranch.id);
    } else if (activeRegion) {
      label = activeRegion.name;
      code = activeRegion.code;
      const rBranches = branches.filter((b) => b.region_id === activeRegion.id);
      subLabel = `${rBranches.length} Active Branches · ${activeRegion.assigned_districts.length} Districts`;
      target = Number(activeRegion.monthly_target || 0);
      accentColor = activeRegion.color || activeZone?.color || '#16A34A';
      manager =
        users.find((u) => u.id === activeRegion.manager_id) ||
        users.find((u) => u.region_id === activeRegion.id && u.role === 'regional_manager') ||
        null;
      scopedBranches = rBranches;
      const bIds = new Set(rBranches.map((b) => b.id));
      scopedProposals = approvedProposals.filter(
        (p) => p.region_id === activeRegion.id || (p.branch_id && bIds.has(p.branch_id))
      );
      scopedPending = pendingProposals.filter(
        (p) => p.region_id === activeRegion.id || (p.branch_id && bIds.has(p.branch_id))
      );
    } else if (activeZone) {
      label = activeZone.name;
      code = activeZone.code;
      const zRegions = regions.filter((r) => r.zone_id === activeZone.id);
      const rIds = new Set(zRegions.map((r) => r.id));
      const zBranches = branches.filter((b) => rIds.has(b.region_id));
      subLabel = `${zRegions.length} Regions · ${zBranches.length} Branches · ${activeZone.assigned_districts.length} Districts`;
      target = Number(activeZone.monthly_target || 0);
      accentColor = activeZone.color || '#10B981';
      manager =
        users.find((u) => u.id === activeZone.manager_id) ||
        users.find((u) => u.zone_id === activeZone.id && u.role === 'zonal_manager') ||
        null;
      scopedBranches = zBranches;
      const bIds = new Set(zBranches.map((b) => b.id));
      scopedProposals = approvedProposals.filter(
        (p) => p.zone_id === activeZone.id || (p.branch_id && bIds.has(p.branch_id))
      );
      scopedPending = pendingProposals.filter(
        (p) => p.zone_id === activeZone.id || (p.branch_id && bIds.has(p.branch_id))
      );
    }

    const collected = scopedProposals.reduce((s, p) => s + Number(p.principal_amount), 0);
    const pendingAmt = scopedPending.reduce((s, p) => s + Number(p.principal_amount), 0);
    const branchIdSet = new Set(scopedBranches.map((b) => b.id));
    const scopedExpRows = monthApprovedExpenses.filter((e) =>
      activeBranch || activeRegion || activeZone
        ? Boolean(e.branch_id && branchIdSet.has(e.branch_id))
        : true
    );
    const costs = { rent: 0, electricity: 0, water: 0, salaries: 0, other: 0, commissions: 0, totalExpenses: 0, totalCosts: 0 };
    scopedExpRows.forEach((e) => {
      const amt = Number(e.amount || 0);
      const bucket = classifyExpenseBucket(e.category, e.title);
      costs[bucket] += amt;
      costs.totalExpenses += amt;
    });
    const scopedPropIds = new Set(scopedProposals.map((p) => p.id));
    costs.commissions = commissions
      .filter((c) => scopedPropIds.has(c.proposal_id))
      .reduce((s, c) => s + Number(c.commission_amount || 0), 0);
    costs.totalCosts = costs.totalExpenses + costs.commissions;

    const netProfitability = collected - costs.totalCosts;
    const profitMarginPct = collected > 0 ? (netProfitability / collected) * 100 : 0;
    const attainmentPct = target > 0 ? (collected / target) * 100 : collected > 0 ? 100 : 0;

    return {
      label,
      subLabel,
      code,
      target,
      collected,
      pendingAmt,
      pendingCount: scopedPending.length,
      approvedCount: scopedProposals.length,
      scopedExpenses: costs.totalExpenses,
      costs,
      netProfitability,
      profitMarginPct,
      attainmentPct,
      accentColor,
      manager,
      scopedBranches,
    };
  }, [activeBranch, activeRegion, activeZone, zones, regions, branches, users, approvedProposals, pendingProposals, monthApprovedExpenses, commissions]);

  const resetToScopeFloor = () => {
    setSelectedZoneId(initialZoneId);
    setSelectedRegionId(initialRegionId);
    setSelectedBranchId(initialBranchId);
    setManualZoomScale(1);
  };

  const handleSelectZone = (zoneId: string | null) => {
    if (initialZoneId && zoneId !== initialZoneId) return;
    setSelectedZoneId(zoneId);
    setSelectedRegionId(null);
    setSelectedBranchId(null);
    setManualZoomScale(1);
  };

  const handleSelectRegion = (region: Region) => {
    if (initialRegionId && region.id !== initialRegionId) return;
    setSelectedZoneId(region.zone_id);
    setSelectedRegionId(region.id);
    setSelectedBranchId(null);
    setManualZoomScale(1);
  };

  const handleSelectBranch = (branch: Branch) => {
    const parentRegion = regions.find((r) => r.id === branch.region_id) || null;
    if (parentRegion) {
      setSelectedZoneId(parentRegion.zone_id);
      setSelectedRegionId(parentRegion.id);
    }
    setSelectedBranchId(branch.id);
    setManualZoomScale(1);
  };

  const handleDistrictClick = (dist: DistrictGeo) => {
    const st = districtStats[dist.code];
    if (!st) return;
    if (st.region) {
      handleSelectRegion(st.region);
    } else if (st.zone) {
      handleSelectZone(st.zone.id);
    }
  };

  const hoveredDistrict = hoveredDistrictCode ? DISTRICT_BY_CODE[hoveredDistrictCode] : null;
  const hoveredStats = hoveredDistrictCode ? districtStats[hoveredDistrictCode] : null;
  const hoveredBranch = hoveredBranchId ? branches.find((b) => b.id === hoveredBranchId) || null : null;

  const isZoomed = Boolean(activeZone || activeRegion || activeBranch || manualZoomScale > 1);

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
      {/* Top Executive Command Strip — NGZ Forest Emerald */}
      <div className="px-6 py-4 bg-gradient-to-r from-[#0D4A1F] via-[#115C28] to-[#0D4A1F] text-white flex flex-wrap items-center justify-between gap-3 border-b border-emerald-900/50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-[#C4E344]/35 flex items-center justify-center text-[#C4E344]">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold tracking-tight">Sri Lanka Territory & NAC Command Map</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#16A34A]/30 border border-[#C4E344]/30 text-[#86EFAC] text-[10px] font-bold uppercase tracking-wider">
                25 Districts · {monthDisplayLabel}
              </span>
            </div>
            {/* Interactive Breadcrumb */}
            <div className="flex items-center flex-wrap gap-1 text-xs text-emerald-100/70 mt-0.5">
              <button
                onClick={resetToScopeFloor}
                disabled={Boolean(initialZoneId)}
                className={`hover:text-[#C4E344] transition ${
                  !activeZone && !activeRegion && !activeBranch ? 'text-[#C4E344] font-semibold' : ''
                } ${initialZoneId ? 'cursor-default' : 'cursor-pointer'}`}
              >
                All Island
              </button>
              {activeZone && (
                <>
                  <ChevronRight className="w-3 h-3 text-emerald-500/60" />
                  <button
                    onClick={() => handleSelectZone(activeZone.id)}
                    className={`hover:text-[#C4E344] transition cursor-pointer ${
                      activeZone && !activeRegion ? 'text-[#C4E344] font-semibold' : ''
                    }`}
                  >
                    {activeZone.name}
                  </button>
                </>
              )}
              {activeRegion && (
                <>
                  <ChevronRight className="w-3 h-3 text-emerald-500/60" />
                  <button
                    onClick={() => handleSelectRegion(activeRegion)}
                    className={`hover:text-[#C4E344] transition cursor-pointer ${
                      activeRegion && !activeBranch ? 'text-[#C4E344] font-semibold' : ''
                    }`}
                  >
                    {activeRegion.name}
                  </button>
                </>
              )}
              {activeBranch && (
                <>
                  <ChevronRight className="w-3 h-3 text-emerald-500/60" />
                  <span className="text-[#C4E344] font-semibold">{activeBranch.name}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Month Selector, Mode Toggle & Quick Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5 border border-white/15">
            <Calendar className="w-3.5 h-3.5 text-[#C4E344]" />
            <select
              value={activeMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              aria-label="Filter Map Analytics Month"
              className="bg-transparent text-xs font-semibold text-white outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-[#0D4A1F] text-white">
                All Months
              </option>
              {nacReport.availableMonths.map((m) => (
                <option key={m} value={m} className="bg-[#0D4A1F] text-white">
                  {formatMapMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex rounded-xl bg-white/10 p-1 border border-white/10">
            <button
              onClick={() => setColorMode('zones')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                colorMode === 'zones'
                  ? 'bg-[#16A34A] text-white shadow'
                  : 'text-emerald-100/80 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" /> Territory Zones
            </button>
            <button
              onClick={() => setColorMode('heatmap')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                colorMode === 'heatmap'
                  ? 'bg-[#16A34A] text-white shadow'
                  : 'text-emerald-100/80 hover:text-white'
              }`}
            >
              <Flame className="w-3.5 h-3.5" /> Capital Heat Map
            </button>
            <button
              onClick={() => setColorMode('profitability')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                colorMode === 'profitability'
                  ? 'bg-[#16A34A] text-white shadow'
                  : 'text-emerald-100/80 hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" /> Profitability (NAC)
            </button>
          </div>
          {isZoomed && (
            <button
              onClick={resetToScopeFloor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset View
            </button>
          )}
        </div>
      </div>

      {/* NAC Leading Winners Ribbon */}
      {(nacReport.leadingZone || nacReport.leadingBranch || nacReport.mostProfitableBranch || nacReport.leadingBdo) && (
        <div className="px-6 py-2.5 bg-emerald-50/70 border-b border-emerald-100 flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
            <Crown className="w-3.5 h-3.5 text-[#16A34A]" /> Leading Now:
          </span>
          {nacReport.leadingZone && nacReport.leadingZone.investmentBrought > 0 && (
            <button
              onClick={() => handleSelectZone(nacReport.leadingZone!.id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-emerald-200 hover:border-emerald-400 text-slate-800 font-semibold transition cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: nacReport.leadingZone.color }} />
              Top Zone: <strong>{nacReport.leadingZone.name}</strong> ({formatLKR(nacReport.leadingZone.investmentBrought, true)})
            </button>
          )}
          {nacReport.leadingBranch && nacReport.leadingBranch.investmentBrought > 0 && (
            <button
              onClick={() => {
                const br = branches.find((b) => b.id === nacReport.leadingBranch?.id);
                if (br) handleSelectBranch(br);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-emerald-200 hover:border-emerald-400 text-slate-800 font-semibold transition cursor-pointer"
            >
              Top Branch: <strong>{nacReport.leadingBranch.name}</strong> ({formatLKR(nacReport.leadingBranch.investmentBrought, true)})
            </button>
          )}
          {nacReport.mostProfitableBranch && (
            <button
              onClick={() => {
                const br = branches.find((b) => b.id === nacReport.mostProfitableBranch?.id);
                if (br) handleSelectBranch(br);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0D4A1F] text-[#C4E344] font-semibold transition cursor-pointer"
            >
              Most Profitable: <strong>{nacReport.mostProfitableBranch.name}</strong> ({formatLKR(nacReport.mostProfitableBranch.netProfitability, true)} net)
            </button>
          )}
          {nacReport.leadingBdo && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-700 font-medium">
              Top BDO: <strong>{nacReport.leadingBdo.fullName}</strong> ({formatLKR(nacReport.leadingBdo.investmentBrought, true)})
            </span>
          )}
        </div>
      )}

      {/* Quick Zone Filter Pills */}
      {!initialZoneId && zones.length > 0 && (
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200/80 flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
            Zones:
          </span>
          <button
            onClick={() => handleSelectZone(null)}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition shrink-0 cursor-pointer ${
              !selectedZoneId
                ? 'bg-[#0D4A1F] text-[#C4E344] shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:border-emerald-300'
            }`}
          >
            National ({zones.length})
          </button>
          {zones.map((z) => {
            const active = selectedZoneId === z.id;
            return (
              <button
                key={z.id}
                onClick={() => handleSelectZone(z.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0D4A1F] text-white ring-2 ring-[#22C55E]'
                    : 'bg-white border border-slate-200 text-slate-700 hover:border-emerald-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: z.color }} />
                {z.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Split-Screen 60 / 40 Grid — Prominent Map Size */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT 60% — Interactive High-Resolution Vector Map */}
        <div className="lg:col-span-7 relative bg-gradient-to-br from-[#061810] via-[#0B291C] to-[#081F15] min-h-[640px] lg:min-h-[700px] flex flex-col justify-between overflow-hidden select-none">
          {/* Subtle Ambient Radial Glow */}
          <div
            className="pointer-events-none absolute inset-0 opacity-45"
            style={{
              background:
                'radial-gradient(circle at 48% 52%, rgba(34, 197, 94, 0.16) 0%, rgba(16, 185, 129, 0.06) 38%, transparent 72%)',
            }}
          />

          {/* Top-Left Floating Legend */}
          <div className="relative z-10 flex items-start justify-between p-4 pointer-events-none">
            <div className="pointer-events-auto bg-[#061810]/85 backdrop-blur-md border border-white/10 rounded-2xl px-3.5 py-2.5 text-xs text-slate-200 max-w-xs">
              {colorMode === 'zones' ? (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/80">
                    Active Zone Coverage
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {zones.map((z) => (
                      <span key={z.id} className="inline-flex items-center gap-1 text-[11px]">
                        <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: z.color }} />
                        {z.code}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#123324] border border-white/20" />
                      Unassigned
                    </span>
                  </div>
                </div>
              ) : colorMode === 'profitability' ? (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/80">
                    NAC Net Profitability Scale
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-300">
                    <span>Loss</span>
                    <div className="flex h-2 w-28 rounded-full overflow-hidden">
                      <span className="flex-1 bg-[#991B1B]" />
                      <span className="flex-1 bg-[#123324]" />
                      <span className="flex-1 bg-[#047857]" />
                      <span className="flex-1 bg-[#16A34A]" />
                      <span className="flex-1 bg-[#C4E344]" />
                    </div>
                    <span>{formatLKR(maxDistrictProfit, true)}</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/80">
                    Capital Density Scale
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-300">
                    <span>Rs. 0</span>
                    <div className="flex h-2 w-24 rounded-full overflow-hidden">
                      <span className="flex-1 bg-[#123324]" />
                      <span className="flex-1 bg-[#0F5132]" />
                      <span className="flex-1 bg-[#15803D]" />
                      <span className="flex-1 bg-[#22C55E]" />
                      <span className="flex-1 bg-[#C4E344]" />
                    </div>
                    <span>{formatLKR(maxDistrictCollected, true)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* Zoom Controls */}
            <div className="pointer-events-auto flex flex-col gap-1.5 bg-[#061810]/85 backdrop-blur-md border border-white/10 rounded-2xl p-1.5">
              <button
                onClick={() => setManualZoomScale((s) => Math.min(3.5, Number((s + 0.4).toFixed(1))))}
                title="Zoom In"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-[#C4E344] transition cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setManualZoomScale((s) => Math.max(1, Number((s - 0.4).toFixed(1))))}
                title="Zoom Out"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-[#C4E344] transition cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={resetToScopeFloor}
                title="Reset Island View"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-200 hover:bg-white/10 hover:text-[#C4E344] transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Vector SVG Map — Enlarged Prominent Canvas */}
          <div className="relative flex-1 flex items-center justify-center px-4 pb-4 -mt-4">
            <svg
              viewBox={`${animatedBox.x} ${animatedBox.y} ${animatedBox.w} ${animatedBox.h}`}
              className="w-full max-h-[580px] drop-shadow-[0_24px_40px_rgba(0,0,0,0.65)]"
              role="img"
              aria-label="Interactive Sri Lanka 25 Districts Vector Map"
            >
              <defs>
                <pattern id="lkGrid" width="36" height="36" patternUnits="userSpaceOnUse">
                  <path
                    d="M 36 0 L 0 0 0 36"
                    fill="none"
                    stroke="rgba(74,222,128,0.06)"
                    strokeWidth="0.7"
                  />
                </pattern>
                <filter id="districtGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* Coordinate Grid Layer */}
              <rect
                x={-300}
                y={-300}
                width={1200}
                height={1500}
                fill="url(#lkGrid)"
                pointerEvents="none"
              />

              {/* 25 High-Resolution District Vector Paths */}
              {SRI_LANKA_DISTRICTS.map((dist) => {
                const st = districtStats[dist.code];
                const isHovered = hoveredDistrictCode === dist.code;

                // Focus filtering when drilled into Zone/Region/Branch
                const inSelectedZone =
                  !activeZone ||
                  activeZone.assigned_districts.includes(dist.code) ||
                  st?.zone?.id === activeZone.id;
                const inSelectedRegion =
                  !activeRegion ||
                  activeRegion.assigned_districts.includes(dist.code) ||
                  st?.region?.id === activeRegion.id;
                const inSelectedBranch =
                  !activeBranch || activeBranch.district_code === dist.code;

                const isInFocus = inSelectedZone && inSelectedRegion && inSelectedBranch;

                let fillColor = '#123324';
                let fillOpacity = 0.85;

                if (colorMode === 'heatmap') {
                  fillColor = getHeatColor((st?.collected || 0) / maxDistrictCollected);
                  fillOpacity = isInFocus ? 0.92 : 0.25;
                } else if (colorMode === 'profitability') {
                  fillColor = getProfitColor(st?.netProfit || 0, maxDistrictProfit);
                  fillOpacity = isInFocus ? 0.92 : 0.25;
                } else {
                  if (st?.zone) {
                    fillColor = st.zone.color;
                    fillOpacity = isInFocus ? (isHovered ? 0.95 : 0.74) : 0.18;
                  } else {
                    fillColor = '#123324';
                    fillOpacity = isInFocus ? (isHovered ? 0.9 : 0.65) : 0.2;
                  }
                }

                const strokeColor = isHovered
                  ? '#C4E344'
                  : isInFocus && (activeZone || activeRegion)
                  ? 'rgba(255,255,255,0.68)'
                  : 'rgba(134,239,172,0.28)';

                return (
                  <path
                    key={dist.code}
                    d={dist.svgPath}
                    fill={fillColor}
                    fillOpacity={fillOpacity}
                    stroke={strokeColor}
                    strokeWidth={isHovered ? 1.8 : isZoomed ? 0.9 : 0.75}
                    strokeLinejoin="round"
                    filter={isHovered ? 'url(#districtGlow)' : undefined}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredDistrictCode(dist.code)}
                    onMouseLeave={() => setHoveredDistrictCode(null)}
                    onClick={() => handleDistrictClick(dist)}
                  />
                );
              })}

              {/* District Labels (visible when zoomed in or hovered/major districts) */}
              {SRI_LANKA_DISTRICTS.map((dist) => {
                const st = districtStats[dist.code];
                const isHovered = hoveredDistrictCode === dist.code;
                const inFocus =
                  (!activeZone ||
                    activeZone.assigned_districts.includes(dist.code) ||
                    st?.zone?.id === activeZone.id) &&
                  (!activeRegion ||
                    activeRegion.assigned_districts.includes(dist.code) ||
                    st?.region?.id === activeRegion.id);

                const showLabel =
                  isHovered ||
                  (isZoomed && inFocus) ||
                  (!isZoomed && st?.branches && st.branches.length > 0);

                if (!showLabel) return null;

                return (
                  <g
                    key={`lbl-${dist.code}`}
                    transform={`translate(${dist.labelX}, ${dist.labelY})`}
                    pointerEvents="none"
                  >
                    <text
                      textAnchor="middle"
                      dy="0.32em"
                      fontSize={isZoomed ? 7.5 : 8.5}
                      fontWeight={isHovered ? 700 : 600}
                      fill={isHovered ? '#C4E344' : '#F8FAFC'}
                      stroke="#061810"
                      strokeWidth={2.2}
                      paintOrder="stroke"
                      style={{ letterSpacing: '0.02em' }}
                    >
                      {dist.name}
                    </text>
                  </g>
                );
              })}

              {/* GPS Branch Pins */}
              {branches.map((branch) => {
                const pt = latLngToSvg(branch.latitude, branch.longitude);
                const parentRegion = regions.find((r) => r.id === branch.region_id);
                const parentZone = parentRegion
                  ? zones.find((z) => z.id === parentRegion.zone_id)
                  : null;
                const isSelected = selectedBranchId === branch.id;
                const isHovered = hoveredBranchId === branch.id;
                const visibleInScope =
                  (!activeZone || parentZone?.id === activeZone.id) &&
                  (!activeRegion || parentRegion?.id === activeRegion.id);

                const pinColor = isSelected
                  ? '#C4E344'
                  : parentZone?.color || '#22C55E';

                const pinRadius = isSelected || isHovered ? 6 : 4.3;

                return (
                  <g
                    key={branch.id}
                    transform={`translate(${pt.x}, ${pt.y})`}
                    opacity={visibleInScope ? 1 : 0.25}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBranchId(branch.id)}
                    onMouseLeave={() => setHoveredBranchId(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectBranch(branch);
                    }}
                  >
                    {/* Pulse Radar Ring */}
                    {(isSelected || isHovered || visibleInScope) && (
                      <circle
                        r={isSelected ? 14 : 10}
                        fill="none"
                        stroke={pinColor}
                        strokeWidth={isSelected ? 1.8 : 1.1}
                        strokeOpacity={0.55}
                      >
                        <animate
                          attributeName="r"
                          from="4"
                          to={isSelected ? '18' : '13'}
                          dur="2s"
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from="0.85"
                          to="0"
                          dur="2s"
                          repeatCount="indefinite"
                        />
                      </circle>
                    )}

                    {/* Outer Halo */}
                    <circle
                      r={pinRadius + 1.8}
                      fill="#0B101B"
                      fillOpacity={0.85}
                    />
                    {/* Core Pin */}
                    <circle
                      r={pinRadius}
                      fill={pinColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.4}
                    />

                    {/* Pin Label on Hover / Select / Region Zoom */}
                    {(isSelected || isHovered || activeRegion?.id === branch.region_id) && (
                      <g transform="translate(8, -8)">
                        <rect
                          x={0}
                          y={-9}
                          width={Math.max(branch.name.length * 4.6 + 10, 48)}
                          height={15}
                          rx={4}
                          fill="#0B101B"
                          fillOpacity={0.92}
                          stroke={pinColor}
                          strokeWidth={0.8}
                        />
                        <text
                          x={5}
                          y={1}
                          fontSize={7.5}
                          fontWeight={700}
                          fill="#FFFFFF"
                        >
                          {branch.name}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Floating Interactive Hover Inspector Card */}
          <div className="relative z-10 px-4 pb-4 pointer-events-none min-h-[76px] flex items-end justify-between gap-3">
            {hoveredBranch ? (
              <div className="pointer-events-auto bg-[#061810]/95 backdrop-blur-md border border-[#C4E344]/45 rounded-2xl px-4 py-3 text-white shadow-xl flex items-center justify-between gap-5 w-full max-w-lg">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#C4E344]" />
                    <span className="text-xs font-bold">{hoveredBranch.name}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-emerald-200">
                      {hoveredBranch.code}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-200/75 mt-0.5">
                    {hoveredBranch.address || 'Branch Location'} · GPS {hoveredBranch.latitude.toFixed(3)}, {hoveredBranch.longitude.toFixed(3)}
                  </div>
                </div>
                {(() => {
                  const row = nacBranchById[hoveredBranch.id];
                  return (
                    <div className="text-right shrink-0">
                      <div className="text-[10px] uppercase text-emerald-200/70">
                        {row ? `Capital ${formatLKR(row.investmentBrought, true)}` : 'Monthly Target'}
                      </div>
                      <div className="text-xs font-bold text-[#C4E344]">
                        {row
                          ? `Net ${formatLKR(row.netProfitability, true)} (${row.profitMarginPct.toFixed(0)}%)`
                          : formatLKR(hoveredBranch.monthly_target, true)}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : hoveredDistrict ? (
              <div className="pointer-events-auto bg-[#061810]/95 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-3 text-white shadow-xl flex items-center justify-between gap-4 w-full max-w-lg">
                <div>
                  <div className="flex items-center gap-2">
                    {hoveredStats?.zone && (
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: hoveredStats.zone.color }}
                      />
                    )}
                    <span className="text-xs font-bold">{hoveredDistrict.name} District</span>
                    <span className="text-[10px] font-mono text-emerald-200/70">{hoveredDistrict.code}</span>
                  </div>
                  <div className="text-[11px] text-emerald-100/75 mt-0.5">
                    {hoveredDistrict.province} Province ·{' '}
                    {hoveredStats?.zone ? (
                      <span className="text-[#C4E344] font-medium">
                        {hoveredStats.zone.name}
                        {hoveredStats.region ? ` / ${hoveredStats.region.name}` : ''}
                      </span>
                    ) : (
                      <span className="text-emerald-200/50">Open Territory (Unassigned)</span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-[#C4E344]">
                    {formatLKR(hoveredStats?.collected || 0, true)}
                  </div>
                  <div className="text-[10px] text-emerald-200/70">
                    OpEx {formatLKR(hoveredStats?.costs || 0, true)} · {hoveredStats?.branches.length || 0} Br
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-emerald-100/85 bg-[#061810]/70 border border-white/10 rounded-xl px-3 py-1.5">
                Hover any Sri Lanka district or branch pin to inspect live investment & NAC profitability · Click to drill down
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 40% — Executive Telemetry, NAC Costs & Hierarchical Drill-Down */}
        <div className="lg:col-span-5 p-6 bg-emerald-50/35 flex flex-col justify-between gap-4 border-t lg:border-t-0 lg:border-l border-slate-200">
          {/* Active Scope Header & Manager Card */}
          <div className="space-y-3.5">
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: scopedData.accentColor }}
                    />
                    <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                      {scopedData.code}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 mt-0.5">
                    {scopedData.label}
                  </h3>
                  <p className="text-xs text-slate-500">{scopedData.subLabel}</p>
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                    scopedData.attainmentPct >= 100
                      ? 'bg-emerald-100 text-emerald-800'
                      : scopedData.attainmentPct >= 60
                      ? 'bg-green-100 text-green-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {scopedData.attainmentPct < 60 && scopedData.target > 0 && (
                    <AlertTriangle className="w-3 h-3" />
                  )}
                  {scopedData.attainmentPct >= 100 && <Award className="w-3 h-3" />}
                  {scopedData.attainmentPct.toFixed(1)}% Target
                </span>
              </div>

              {/* Attainment Bar */}
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-500 font-medium">Capital Brought ({monthDisplayLabel})</span>
                  <span className="font-bold text-slate-900">
                    {formatLKR(scopedData.collected, true)} / {formatLKR(scopedData.target, true)}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.min(100, scopedData.attainmentPct)}%`,
                      backgroundColor:
                        scopedData.attainmentPct >= 85
                          ? '#16A34A'
                          : scopedData.attainmentPct >= 50
                          ? '#22C55E'
                          : '#F59E0B',
                    }}
                  />
                </div>
              </div>

              {/* Assigned Territory Leader */}
              {scopedData.manager && (
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[#0D4A1F] text-[#C4E344] flex items-center justify-center font-bold text-xs">
                      {scopedData.manager.full_name
                        .split(' ')
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join('')}
                    </div>
                    <div>
                      <div className="font-semibold text-slate-900">{scopedData.manager.full_name}</div>
                      <div className="text-[11px] text-slate-400">
                        Territory Lead · {scopedData.manager.employee_code || scopedData.manager.role}
                      </div>
                    </div>
                  </div>
                  {scopedData.manager.phone && (
                    <span className="text-[11px] font-mono text-slate-500">{scopedData.manager.phone}</span>
                  )}
                </div>
              )}
            </div>

            {/* 4 Mini KPI Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80">
                <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                  <span>Capital Brought</span>
                  <TrendingUp className="w-3.5 h-3.5 text-[#16A34A]" />
                </div>
                <div className="text-base font-extrabold text-slate-900 mt-1">
                  {formatLKR(scopedData.collected, true)}
                </div>
                <div className="text-[11px] text-slate-400">{scopedData.approvedCount} deals closed</div>
              </div>

              <div className="bg-[#0D4A1F] text-white rounded-2xl p-3.5 border border-emerald-900/70">
                <div className="flex items-center justify-between text-emerald-200/80 text-[11px] font-semibold">
                  <span>NAC Net Profit</span>
                  <Crown className="w-3.5 h-3.5 text-[#C4E344]" />
                </div>
                <div
                  className={`text-base font-extrabold mt-1 ${
                    scopedData.netProfitability >= 0 ? 'text-[#C4E344]' : 'text-rose-400'
                  }`}
                >
                  {formatLKR(scopedData.netProfitability, true)}
                </div>
                <div className="text-[11px] text-emerald-100/70">
                  {scopedData.profitMarginPct.toFixed(1)}% net margin
                </div>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80">
                <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                  <span>OpEx + Commissions</span>
                  <Wallet className="w-3.5 h-3.5 text-rose-500" />
                </div>
                <div className="text-base font-extrabold text-slate-900 mt-1">
                  {formatLKR(scopedData.costs.totalCosts, true)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {scopedData.collected > 0
                    ? `${((scopedData.costs.totalCosts / scopedData.collected) * 100).toFixed(1)}% cost ratio`
                    : 'No cost ratio yet'}
                </div>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80">
                <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold">
                  <span>Pending Pipeline</span>
                  <Target className="w-3.5 h-3.5 text-amber-500" />
                </div>
                <div className="text-base font-extrabold text-slate-900 mt-1">
                  {formatLKR(scopedData.pendingAmt, true)}
                </div>
                <div className="text-[11px] text-slate-400">
                  {scopedData.pendingCount} pending · {scopedData.scopedBranches.length} Branches
                </div>
              </div>
            </div>

            {/* NAC Operating Expense Breakdown Card (Rent, Light, Water, Salaries, Other) */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  NAC Cost Breakdown ({monthDisplayLabel})
                </span>
                <span className="text-[11px] font-bold text-slate-700">
                  {formatLKR(scopedData.costs.totalExpenses, true)} OpEx
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-center gap-1 text-slate-500">
                    <Home className="w-3 h-3 text-slate-400" /> Rent
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatLKR(scopedData.costs.rent, true)}</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-center gap-1 text-slate-500">
                    <Lightbulb className="w-3 h-3 text-amber-500" /> Light Bill
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatLKR(scopedData.costs.electricity, true)}</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-center gap-1 text-slate-500">
                    <Droplets className="w-3 h-3 text-sky-500" /> Water Bill
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatLKR(scopedData.costs.water, true)}</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-center gap-1 text-slate-500">
                    <Users className="w-3 h-3 text-emerald-600" /> Salaries
                  </div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatLKR(scopedData.costs.salaries, true)}</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="text-slate-500">Other Bills</div>
                  <div className="font-bold text-slate-900 mt-0.5">{formatLKR(scopedData.costs.other, true)}</div>
                </div>
                <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100">
                  <div className="text-emerald-700 font-medium">Commissions</div>
                  <div className="font-bold text-emerald-900 mt-0.5">{formatLKR(scopedData.costs.commissions, true)}</div>
                </div>
              </div>
            </div>

            {/* Dynamic Drill-Down List */}
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
              {/* LEVEL 4: Branch Selected -> BDO Breakdown */}
              {activeBranch ? (
                <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#16A34A]" /> Branch BDO Leaderboard
                    </h4>
                    <span className="text-[11px] text-slate-400">{activeBranch.code}</span>
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {users
                      .filter((u) => u.branch_id === activeBranch.id)
                      .map((staff) => {
                        const staffCollected = approvedProposals
                          .filter((p) => p.bdo_id === staff.id || p.submitted_by === staff.id)
                          .reduce((s, p) => s + Number(p.principal_amount), 0);
                        const pct =
                          staff.monthly_target > 0
                            ? Math.min(100, (staffCollected / staff.monthly_target) * 100)
                            : 0;
                        return (
                          <div
                            key={staff.id}
                            className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <div>
                                <div className="font-bold text-slate-900">{staff.full_name}</div>
                                <div className="text-[11px] text-slate-400">
                                  {staff.employee_code || staff.role.toUpperCase()}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="font-bold text-[#15803D]">{formatLKR(staffCollected, true)}</div>
                                <div className="text-[10px] text-slate-400">
                                  Target {formatLKR(staff.monthly_target, true)}
                                </div>
                              </div>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#16A34A]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    {users.filter((u) => u.branch_id === activeBranch.id).length === 0 && (
                      <div className="text-xs text-slate-400 py-4 text-center">
                        No staff accounts assigned to this branch yet.
                      </div>
                    )}
                  </div>
                </>
              ) : activeRegion ? (
                /* LEVEL 3: Region Selected -> Branches List */
                <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Branches in {activeRegion.name}
                    </h4>
                    <span className="text-[11px] text-slate-400">Click to inspect BDOs</span>
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {branches
                      .filter((b) => b.region_id === activeRegion.id)
                      .map((b) => {
                        const nacRow = nacBranchById[b.id];
                        const col = nacRow?.investmentBrought || 0;
                        const net = nacRow?.netProfitability || 0;
                        const pct = b.monthly_target > 0 ? Math.min(100, (col / b.monthly_target) * 100) : 0;
                        return (
                          <button
                            key={b.id}
                            onClick={() => handleSelectBranch(b)}
                            className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-emerald-50/60 border border-slate-100 transition cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                {b.name}
                                {nacReport.leadingBranch?.id === b.id && col > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[9px] font-bold">
                                    #1 Lead
                                  </span>
                                )}
                              </span>
                              <span className="font-bold text-[#15803D]">{formatLKR(col, true)}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                              <span>{DISTRICT_BY_CODE[b.district_code || '']?.name || b.district_code}</span>
                              <span>Net {formatLKR(net, true)} · {pct.toFixed(0)}% target</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#16A34A]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    {branches.filter((b) => b.region_id === activeRegion.id).length === 0 && (
                      <div className="text-xs text-slate-400 py-4 text-center">
                        No branches created under this region yet.
                      </div>
                    )}
                  </div>
                </>
              ) : activeZone ? (
                /* LEVEL 2: Zone Selected -> Regions Breakdown */
                <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Regions in {activeZone.name}
                    </h4>
                    <span className="text-[11px] text-slate-400">Click to zoom</span>
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {regions
                      .filter((r) => r.zone_id === activeZone.id)
                      .map((r) => {
                        const nacRow = nacRegionById[r.id];
                        const col = nacRow?.investmentBrought || 0;
                        const net = nacRow?.netProfitability || 0;
                        const rBranchCount = branches.filter((b) => b.region_id === r.id).length;
                        const pct = r.monthly_target > 0 ? Math.min(100, (col / r.monthly_target) * 100) : 0;
                        return (
                          <button
                            key={r.id}
                            onClick={() => handleSelectRegion(r)}
                            className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-emerald-50/60 border border-slate-100 transition cursor-pointer"
                          >
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: r.color || activeZone.color }}
                                />
                                {r.name}
                                {nacReport.leadingRegion?.id === r.id && col > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[9px] font-bold">
                                    #1 Lead
                                  </span>
                                )}
                              </span>
                              <span className="font-bold text-slate-900">{formatLKR(col, true)}</span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                              <span>
                                {rBranchCount} branch(es) · Net {formatLKR(net, true)}
                              </span>
                              <span>{pct.toFixed(0)}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${pct}%`, backgroundColor: r.color || activeZone.color }}
                              />
                            </div>
                          </button>
                        );
                      })}
                    {regions.filter((r) => r.zone_id === activeZone.id).length === 0 && (
                      <div className="text-xs text-slate-400 py-4 text-center">
                        No regions created under this zone yet.
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* LEVEL 1: National -> Zones NAC Leaderboard */
                <>
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Zone NAC Performance
                    </h4>
                    <span className="text-[11px] text-slate-400">Click zone to drill down</span>
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {nacReport.zones.map((zn) => {
                      const zRegCount = regions.filter((r) => r.zone_id === zn.id).length;
                      const zBrCount = branches.filter((b) =>
                        regions.some((r) => r.zone_id === zn.id && r.id === b.region_id)
                      ).length;
                      const pct = zn.monthlyTarget > 0 ? Math.min(100, zn.targetAttainmentPct) : 0;

                      return (
                        <button
                          key={zn.id}
                          onClick={() => handleSelectZone(zn.id)}
                          className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-emerald-50/60 border border-slate-100 transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-bold text-slate-900 flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zn.color }} />
                              {zn.name}
                              {nacReport.leadingZone?.id === zn.id && zn.investmentBrought > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-[#16A34A] text-white text-[9px] font-bold">
                                  #1 Lead
                                </span>
                              )}
                            </span>
                            <span className="font-bold text-[#15803D]">{formatLKR(zn.investmentBrought, true)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                            <span>
                              {zRegCount} regions · {zBrCount} branches · OpEx {formatLKR(zn.costs.totalCosts, true)}
                            </span>
                            <span className={zn.netProfitability >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                              Net {formatLKR(zn.netProfitability, true)}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${pct}%`, backgroundColor: zn.color }}
                            />
                          </div>
                        </button>
                      );
                    })}
                    {zones.length === 0 && (
                      <div className="text-xs text-slate-400 py-4 text-center">
                        No Zones configured yet. Visit Admin &rarr; Territory Hierarchy to build Sri Lanka zones.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
