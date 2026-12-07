import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  ScrollView,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { LocateFixed, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react-native';
import {
  DISTRICT_BY_CODE,
  formatLKR,
  latLngToSvg,
  MAP_VIEWBOX,
  SRI_LANKA_DISTRICTS,
  type Branch,
  type Expense,
  type Investor,
  type Proposal,
  type Region,
  type Zone,
} from '@novagreen/shared';
import { NGZ_THEME } from '../theme';

interface SriLankaNativeMapProps {
  zones: Zone[];
  regions?: Region[];
  branches: Branch[];
  proposals: Proposal[];
  expenses: Expense[];
  investors?: Investor[];
  compact?: boolean;
  fullScreen?: boolean;
  scopedOnly?: boolean;
  initialZoneId?: string | null;
  initialRegionId?: string | null;
  initialBranchId?: string | null;
  onSelectBranch?: (branch: Branch) => void;
}

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type MapColorMode = 'zones' | 'heat' | 'profit';
type BrowseScope = 'zones' | 'regions' | 'branches';

const DEFAULT_BOX: ViewBoxRect = {
  x: -22,
  y: -18,
  w: MAP_VIEWBOX.width + 44,
  h: MAP_VIEWBOX.height + 36,
};

function focusViewBox(
  districtCodes: string[],
  point: { x: number; y: number } | null,
  zoomFactor: number,
  targetAspectRatio: number
): ViewBoxRect {
  let baseBox = DEFAULT_BOX;

  if (point) {
    const rawW = 165;
    const rawH = rawW / targetAspectRatio;
    baseBox = {
      x: point.x - rawW / 2,
      y: point.y - rawH / 2 + 18,
      w: rawW,
      h: rawH,
    };
  } else if (districtCodes.length > 0) {
    const matched = districtCodes
      .map((c) => DISTRICT_BY_CODE[c])
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    if (matched.length > 0) {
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
      const rawW = Math.max(maxX - minX, 115) + 64;
      const rawH = Math.max(maxY - minY, 135) + 74;
      let w = rawW;
      let h = rawH;
      if (w / h > targetAspectRatio) {
        h = w / targetAspectRatio;
      } else {
        w = h * targetAspectRatio;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2 + 14;
      baseBox = { x: cx - w / 2, y: cy - h / 2, w, h };
    }
  }

  if (zoomFactor <= 1.01) return baseBox;
  const cx = baseBox.x + baseBox.w / 2;
  const cy = baseBox.y + baseBox.h / 2;
  const zw = baseBox.w / zoomFactor;
  const zh = baseBox.h / zoomFactor;
  return { x: cx - zw / 2, y: cy - zh / 2, w: zw, h: zh };
}

export function SriLankaNativeMap({
  zones,
  regions = [],
  branches,
  proposals,
  expenses,
  investors = [],
  fullScreen = true,
  scopedOnly = false,
  initialZoneId = null,
  initialRegionId = null,
  initialBranchId = null,
  onSelectBranch,
}: SriLankaNativeMapProps) {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const [browseScope, setBrowseScope] = useState<BrowseScope>(
    initialBranchId ? 'branches' : initialRegionId ? 'regions' : 'zones'
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(initialZoneId);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(initialRegionId);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(initialBranchId);
  const [colorMode, setColorMode] = useState<MapColorMode>('zones');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: Math.max(300, winWidth),
    h: Math.max(420, winHeight - 130),
  });

  useEffect(() => {
    setSelectedZoneId(initialZoneId);
    setSelectedRegionId(initialRegionId);
    setSelectedBranchId(initialBranchId);
    setSelectedDistrictCode(null);
    setBrowseScope(initialBranchId ? 'branches' : initialRegionId ? 'regions' : 'zones');
  }, [initialZoneId, initialRegionId, initialBranchId]);

  const glassSlideAnim = useRef(new Animated.Value(0)).current;

  const isWideLayout = winWidth >= 680;
  const isCompactPhone = winWidth < 375;

  const approvedProposals = useMemo(
    () => proposals.filter((p) => p.status === 'approved'),
    [proposals]
  );

  const districtStats = useMemo(() => {
    const map: Record<string, { volume: number; expenses: number; count: number; zoneColor?: string }> = {};
    for (const z of zones) {
      for (const code of z.assigned_districts || []) {
        const up = code.trim().toUpperCase();
        if (!map[up]) map[up] = { volume: 0, expenses: 0, count: 0, zoneColor: z.color };
        else map[up].zoneColor = z.color;
      }
    }
    for (const r of regions) {
      for (const code of r.assigned_districts || []) {
        const up = code.trim().toUpperCase();
        if (!map[up]) map[up] = { volume: 0, expenses: 0, count: 0, zoneColor: r.color };
      }
    }
    for (const b of branches) {
      const code = (b.district_code || '').trim().toUpperCase();
      if (!code) continue;
      if (!map[code]) map[code] = { volume: 0, expenses: 0, count: 0 };
      const brProps = approvedProposals.filter((p) => p.branch_id === b.id);
      const brExp = expenses
        .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id === b.id)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      map[code].volume += brProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      map[code].expenses += brExp;
      map[code].count += brProps.length;
    }
    return map;
  }, [branches, approvedProposals, expenses, zones, regions]);

  const maxDistrictVol = useMemo(() => {
    let max = 0;
    for (const st of Object.values(districtStats)) {
      if (st.volume > max) max = st.volume;
    }
    return Math.max(max, 1);
  }, [districtStats]);

  const branchPins = useMemo(
    () =>
      branches.map((b) => {
        const hasCoords =
          Number.isFinite(Number(b.latitude)) &&
          Number.isFinite(Number(b.longitude)) &&
          Number(b.latitude) !== 0;
        const distGeo = b.district_code ? DISTRICT_BY_CODE[b.district_code.toUpperCase()] : undefined;
        const pt = hasCoords
          ? latLngToSvg(Number(b.latitude), Number(b.longitude))
          : distGeo
          ? { x: distGeo.bbox.cx, y: distGeo.bbox.cy }
          : { x: MAP_VIEWBOX.width / 2, y: MAP_VIEWBOX.height / 2 };

        const brProps = approvedProposals.filter((p) => p.branch_id === b.id);
        const vol = brProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
        const exp = expenses
          .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id === b.id)
          .reduce((s, e) => s + Number(e.amount || 0), 0);
        const invCount =
          investors.length > 0 ? new Set(brProps.map((p) => p.investor_id)).size : brProps.length;
        return {
          branch: b,
          x: pt.x,
          y: pt.y,
          vol,
          exp,
          net: vol - exp,
          dealsCount: brProps.length,
          invCount,
        };
      }),
    [branches, approvedProposals, expenses, investors]
  );

  const selectedZone = zones.find((z) => z.id === selectedZoneId) || null;
  const selectedRegion = regions.find((r) => r.id === selectedRegionId) || null;
  const selectedPin = branchPins.find((p) => p.branch.id === selectedBranchId) || null;
  const selectedDistrict = selectedDistrictCode
    ? DISTRICT_BY_CODE[selectedDistrictCode.toUpperCase()] || null
    : null;

  const zoneStats = useMemo(() => {
    if (!selectedZone) return null;
    const zRegions = regions.filter((r) => r.zone_id === selectedZone.id);
    const zRegIds = new Set(zRegions.map((r) => r.id));
    const zBranches = branches.filter((b) => zRegIds.has(b.region_id));
    const zBrIds = new Set(zBranches.map((b) => b.id));
    const zProps = approvedProposals.filter(
      (p) => p.zone_id === selectedZone.id || (p.branch_id && zBrIds.has(p.branch_id))
    );
    const vol = zProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
    const exp = expenses
      .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id && zBrIds.has(e.branch_id))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const targetPct =
      Number(selectedZone.monthly_target) > 0
        ? Math.min(100, Math.round((vol / Number(selectedZone.monthly_target)) * 100))
        : 0;
    return {
      regions: zRegions,
      branches: zBranches,
      vol,
      exp,
      net: vol - exp,
      dealsCount: zProps.length,
      invCount: new Set(zProps.map((p) => p.investor_id)).size,
      targetPct,
    };
  }, [selectedZone, regions, branches, approvedProposals, expenses]);

  const regionStats = useMemo(() => {
    if (!selectedRegion) return null;
    const parentZone = zones.find((z) => z.id === selectedRegion.zone_id) || null;
    const rBranches = branches.filter((b) => b.region_id === selectedRegion.id);
    const rBrIds = new Set(rBranches.map((b) => b.id));
    const rProps = approvedProposals.filter(
      (p) => p.region_id === selectedRegion.id || (p.branch_id && rBrIds.has(p.branch_id))
    );
    const vol = rProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
    const exp = expenses
      .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id && rBrIds.has(e.branch_id))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const targetPct =
      Number(selectedRegion.monthly_target) > 0
        ? Math.min(100, Math.round((vol / Number(selectedRegion.monthly_target)) * 100))
        : 0;
    return {
      parentZone,
      branches: rBranches,
      vol,
      exp,
      net: vol - exp,
      dealsCount: rProps.length,
      invCount: new Set(rProps.map((p) => p.investor_id)).size,
      targetPct,
    };
  }, [selectedRegion, zones, branches, approvedProposals, expenses]);

  const districtBranches = selectedDistrictCode
    ? branchPins.filter(
        (p) => (p.branch.district_code || '').toUpperCase() === selectedDistrictCode.toUpperCase()
      )
    : [];

  useEffect(() => {
    if (selectedPin || selectedRegion || selectedDistrict || selectedZone) {
      glassSlideAnim.setValue(0.88);
      Animated.spring(glassSlideAnim, {
        toValue: 1,
        friction: 8,
        tension: 75,
        useNativeDriver: true,
      }).start();
    }
  }, [selectedPin, selectedRegion, selectedDistrict, selectedZone, glassSlideAnim]);

  const containerRatio = Math.max(0.5, canvasSize.w / Math.max(300, canvasSize.h));

  const focusCodes = useMemo(() => {
    if (selectedDistrictCode) return [selectedDistrictCode.toUpperCase()];
    if (selectedRegion) {
      const codes = [...(selectedRegion.assigned_districts || [])];
      branches
        .filter((b) => b.region_id === selectedRegion.id && b.district_code)
        .forEach((b) => codes.push(b.district_code!));
      return codes.map((d) => d.toUpperCase());
    }
    if (selectedZone) {
      const codes = [...(selectedZone.assigned_districts || [])];
      const regIds = new Set(regions.filter((r) => r.zone_id === selectedZone.id).map((r) => r.id));
      branches
        .filter((b) => regIds.has(b.region_id) && b.district_code)
        .forEach((b) => codes.push(b.district_code!));
      return codes.map((d) => d.toUpperCase());
    }
    return [];
  }, [selectedDistrictCode, selectedRegion, selectedZone, regions, branches]);

  const activeViewBox = useMemo(
    () =>
      focusViewBox(
        focusCodes,
        selectedPin ? { x: selectedPin.x, y: selectedPin.y } : null,
        zoomLevel,
        containerRatio
      ),
    [focusCodes, selectedPin, zoomLevel, containerRatio]
  );

  const allowedDistrictSet = useMemo(() => {
    const s = new Set<string>();
    zones.forEach((z) => (z.assigned_districts || []).forEach((c) => s.add(c.toUpperCase())));
    regions.forEach((r) => (r.assigned_districts || []).forEach((c) => s.add(c.toUpperCase())));
    branches.forEach((b) => {
      if (b.district_code) s.add(b.district_code.toUpperCase());
    });
    return s;
  }, [zones, regions, branches]);

  const isFocused = Boolean(
    selectedDistrictCode ||
      zoomLevel > 1 ||
      (selectedBranchId && (!scopedOnly || selectedBranchId !== initialBranchId)) ||
      (selectedRegionId && (!scopedOnly || selectedRegionId !== initialRegionId)) ||
      (selectedZoneId && (!scopedOnly || selectedZoneId !== initialZoneId))
  );
  const pinScale =
    selectedZoneId || selectedRegionId || selectedDistrictCode || selectedBranchId || zoomLevel > 1 ? 0.72 : 1;

  const resetView = () => {
    setSelectedZoneId(scopedOnly ? initialZoneId : null);
    setSelectedRegionId(scopedOnly ? initialRegionId : null);
    setSelectedDistrictCode(null);
    setSelectedBranchId(scopedOnly ? initialBranchId : null);
    setZoomLevel(1);
  };

  const selectZone = (z: Zone) => {
    if (scopedOnly && (initialRegionId || initialBranchId || !zones.some((x) => x.id === z.id))) return;
    setSelectedZoneId(z.id);
    setSelectedRegionId(null);
    setSelectedBranchId(null);
    setSelectedDistrictCode(null);
  };

  const selectRegion = (r: Region) => {
    if (scopedOnly && (initialBranchId || !regions.some((x) => x.id === r.id))) return;
    setSelectedZoneId(zones.some((z) => z.id === r.zone_id) ? r.zone_id || null : null);
    setSelectedRegionId(r.id);
    setSelectedBranchId(null);
    setSelectedDistrictCode(null);
  };

  const selectBranch = (b: Branch) => {
    if (scopedOnly && (!branches.some((x) => x.id === b.id) || (initialBranchId && b.id !== initialBranchId))) return;
    const parentReg = regions.find((r) => r.id === b.region_id) || null;
    if (parentReg) {
      setSelectedRegionId(parentReg.id);
      setSelectedZoneId(zones.some((z) => z.id === parentReg.zone_id) ? parentReg.zone_id || null : null);
    }
    setSelectedBranchId(b.id);
    setSelectedDistrictCode(b.district_code || null);
    onSelectBranch?.(b);
  };

  const activeDistrictSet = useMemo(() => {
    if (selectedRegion) {
      const s = new Set((selectedRegion.assigned_districts || []).map((c) => c.toUpperCase()));
      branches
        .filter((b) => b.region_id === selectedRegion.id && b.district_code)
        .forEach((b) => s.add(b.district_code!.toUpperCase()));
      return s;
    }
    if (selectedZone) {
      const s = new Set((selectedZone.assigned_districts || []).map((c) => c.toUpperCase()));
      const regIds = new Set(regions.filter((r) => r.zone_id === selectedZone.id).map((r) => r.id));
      branches
        .filter((b) => regIds.has(b.region_id) && b.district_code)
        .forEach((b) => s.add(b.district_code!.toUpperCase()));
      return s;
    }
    return scopedOnly ? allowedDistrictSet : null;
  }, [selectedRegion, selectedZone, regions, branches, scopedOnly, allowedDistrictSet]);

  const branchTargetPct =
    selectedPin && Number(selectedPin.branch.monthly_target) > 0
      ? Math.min(100, Math.round((selectedPin.vol / Number(selectedPin.branch.monthly_target)) * 100))
      : 0;

  const branchRegion = selectedPin ? regions.find((r) => r.id === selectedPin.branch.region_id) || null : null;
  const branchZone = branchRegion ? zones.find((z) => z.id === branchRegion.zone_id) || null : null;

  const hasFloatingSelection = Boolean(selectedPin || selectedRegion || selectedDistrict || selectedZone);

  return (
    <View
      onLayout={(ev) => {
        const { width, height } = ev.nativeEvent.layout;
        if (width > 40 && height > 120) {
          if (Math.abs(width - canvasSize.w) > 4 || Math.abs(height - canvasSize.h) > 4) {
            setCanvasSize({ w: width, h: height });
          }
        }
      }}
      style={
        fullScreen
          ? { flex: 1, width: '100%', height: '100%', backgroundColor: '#072210', position: 'relative' }
          : { width: '100%', height: 460, backgroundColor: '#072210', borderRadius: 24, overflow: 'hidden', position: 'relative' }
      }
    >
      {/* Full-Canvas Interactive Sri Lanka Vector Map */}
      <Svg
        width="100%"
        height="100%"
        viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
      >
        <Rect
          x={activeViewBox.x - 100}
          y={activeViewBox.y - 100}
          width={activeViewBox.w + 200}
          height={activeViewBox.h + 200}
          fill="#072210"
        />
        <G>
          {SRI_LANKA_DISTRICTS.map((d) => {
            const codeUp = d.code.toUpperCase();
            const isDistrictAllowed = !scopedOnly || allowedDistrictSet.has(codeUp);
            const stat = isDistrictAllowed ? districtStats[codeUp] : undefined;
            const isSelDist = isDistrictAllowed && selectedDistrictCode?.toUpperCase() === codeUp;
            const inActiveGroup = isDistrictAllowed && (!activeDistrictSet || activeDistrictSet.has(codeUp));

            let fill = '#153821';
            if (!isDistrictAllowed) {
              fill = '#082012';
            } else if (colorMode === 'zones') {
              if (stat?.zoneColor) fill = stat.zoneColor;
              else if (stat && stat.volume > 0) fill = '#4A8C38';
            } else if (colorMode === 'heat') {
              const ratio = (stat?.volume || 0) / maxDistrictVol;
              fill = ratio <= 0 ? '#153821' : ratio < 0.3 ? '#15803D' : ratio < 0.7 ? '#4A8C38' : '#C4E344';
            } else {
              const net = (stat?.volume || 0) - (stat?.expenses || 0);
              fill = net > 0 ? '#22C55E' : net < 0 ? '#E11D48' : '#153821';
            }

            if (isSelDist) fill = '#C4E344';

            return (
              <Path
                key={d.code}
                d={d.svgPath}
                fill={fill}
                fillOpacity={!isDistrictAllowed ? 0.18 : inActiveGroup ? 0.94 : 0.28}
                stroke={isSelDist ? '#FFFFFF' : '#05170B'}
                strokeWidth={(isSelDist ? 2.6 : 1.1) * pinScale}
                onPress={
                  isDistrictAllowed
                    ? () => {
                        const matchedBranch = branches.find(
                          (b) => (b.district_code || '').toUpperCase() === codeUp
                        );
                        const matchedRegion =
                          regions.find((r) =>
                            (r.assigned_districts || []).some((dc) => dc.toUpperCase() === codeUp)
                          ) || (matchedBranch ? regions.find((r) => r.id === matchedBranch.region_id) : undefined);
                        const matchedZone =
                          zones.find((z) =>
                            (z.assigned_districts || []).some((dc) => dc.toUpperCase() === codeUp)
                          ) || (matchedRegion ? zones.find((z) => z.id === matchedRegion.zone_id) : undefined);

                        setSelectedDistrictCode(d.code);
                        setSelectedBranchId(null);
                        setSelectedRegionId(matchedRegion?.id || (scopedOnly ? initialRegionId : null));
                        setSelectedZoneId(matchedZone?.id || (scopedOnly ? initialZoneId : null));
                      }
                    : undefined
                }
              />
            );
          })}

          {branchPins.map(({ branch, x, y }) => {
            const isSel = selectedBranchId === branch.id;
            return (
              <G key={branch.id} onPress={() => selectBranch(branch)}>
                <Circle cx={x} cy={y} r={24 * pinScale} fill="transparent" />
                <Circle
                  cx={x}
                  cy={y}
                  r={(isSel ? 13.5 : 9) * pinScale}
                  fill={isSel ? '#C4E344' : '#FFFFFF'}
                  stroke="#0D4A1F"
                  strokeWidth={2.4 * pinScale}
                />
                <Circle cx={x} cy={y} r={(isSel ? 5 : 3.2) * pinScale} fill="#0D4A1F" />
                <SvgText
                  x={x + 12 * pinScale}
                  y={y + 4 * pinScale}
                  fontSize={13.5 * pinScale}
                  fontWeight="800"
                  fill="#05170B"
                  stroke="#05170B"
                  strokeWidth={3 * pinScale}
                >
                  {branch.code}
                </SvgText>
                <SvgText
                  x={x + 12 * pinScale}
                  y={y + 4 * pinScale}
                  fontSize={13.5 * pinScale}
                  fontWeight="800"
                  fill={isSel ? '#C4E344' : '#FFFFFF'}
                >
                  {branch.code}
                </SvgText>
              </G>
            );
          })}
        </G>
      </Svg>

      {/* TOP FLOATING FROSTED GLASS TOOLBAR + ZONE / REGION / BRANCH SELECTOR */}
      <View
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          right: 10,
          gap: 8,
        }}
      >
        {/* Row 1: Color Modes + Zoom */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <View style={topGlassPillGroup}>
            {(
              [
                { id: 'zones', label: 'Zones' },
                { id: 'heat', label: 'Heat' },
                { id: 'profit', label: 'Margin' },
              ] as const
            ).map((m) => {
              const active = colorMode === m.id;
              return (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setColorMode(m.id)}
                  style={{
                    paddingHorizontal: isCompactPhone ? 8 : 10,
                    paddingVertical: 5,
                    borderRadius: 11,
                    backgroundColor: active ? NGZ_THEME.lime : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '800',
                      color: active ? NGZ_THEME.forest : '#E2EFE5',
                    }}
                  >
                    {m.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={topGlassPillGroup}>
            <TouchableOpacity
              onPress={() => setZoomLevel((z) => Math.min(2.6, Number((z + 0.4).toFixed(1))))}
              style={glassIconBtnStyle}
              accessibilityLabel="Zoom in map"
            >
              <ZoomIn size={14} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setZoomLevel((z) => Math.max(1, Number((z - 0.4).toFixed(1))))}
              style={glassIconBtnStyle}
              accessibilityLabel="Zoom out map"
            >
              <ZoomOut size={14} color="#FFFFFF" />
            </TouchableOpacity>
            {isFocused && (
              <TouchableOpacity
                onPress={resetView}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: NGZ_THEME.lime,
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  borderRadius: 10,
                }}
              >
                <RotateCcw size={11} color={NGZ_THEME.forest} />
                <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest }}>
                  {scopedOnly ? 'Reset' : 'All'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Row 2: Floating Glass Zones / Regions / Branches Switcher */}
        <View style={{ gap: 6 }}>
          <View style={[topGlassPillGroup, { alignSelf: 'flex-start' }]}>
            {(
              [
                { id: 'zones', label: `Zones (${zones.length})` },
                { id: 'regions', label: `Regions (${regions.length})` },
                { id: 'branches', label: `Branches (${branches.length})` },
              ] as const
            ).map((sc) => {
              const active = browseScope === sc.id;
              return (
                <TouchableOpacity
                  key={sc.id}
                  onPress={() => setBrowseScope(sc.id)}
                  style={{
                    paddingHorizontal: isCompactPhone ? 8 : 10,
                    paddingVertical: 5,
                    borderRadius: 10,
                    backgroundColor: active ? 'rgba(255,255,255,0.22)' : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '800',
                      color: active ? NGZ_THEME.lime : '#D1E7D6',
                    }}
                  >
                    {sc.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Horizontal Floating Glass Chips for Selected Hierarchy Level */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {browseScope === 'zones' &&
              zones.map((z) => {
                const active = selectedZoneId === z.id && !selectedRegionId && !selectedBranchId;
                return (
                  <TouchableOpacity
                    key={z.id}
                    onPress={() => selectZone(z)}
                    style={[floatingChipStyle, active && floatingChipActiveStyle]}
                  >
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: z.color || NGZ_THEME.lime }} />
                    <Text style={[floatingChipText, active && { color: NGZ_THEME.forest }]}>{z.name}</Text>
                  </TouchableOpacity>
                );
              })}

            {browseScope === 'regions' &&
              regions.map((r) => {
                const active = selectedRegionId === r.id && !selectedBranchId;
                return (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => selectRegion(r)}
                    style={[floatingChipStyle, active && floatingChipActiveStyle]}
                  >
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: r.color || NGZ_THEME.lime }} />
                    <Text style={[floatingChipText, active && { color: NGZ_THEME.forest }]}>{r.name}</Text>
                  </TouchableOpacity>
                );
              })}

            {browseScope === 'branches' &&
              branchPins.map(({ branch, vol }) => {
                const active = selectedBranchId === branch.id;
                return (
                  <TouchableOpacity
                    key={branch.id}
                    onPress={() => selectBranch(branch)}
                    style={[floatingChipStyle, active && floatingChipActiveStyle]}
                  >
                    <Text style={[floatingChipText, active && { color: NGZ_THEME.forest }]}>
                      {branch.name} ({formatLKR(vol, true)})
                    </Text>
                  </TouchableOpacity>
                );
              })}
          </ScrollView>
        </View>
      </View>

      {/* BOTTOM RESPONSIVE FLOATING FROSTED GLASS DATA OVERLAY (Above Dock) */}
      {hasFloatingSelection ? (
        <Animated.View
          style={{
            position: 'absolute',
            bottom: 84,
            left: isWideLayout ? undefined : 12,
            right: 12,
            width: isWideLayout ? Math.min(410, canvasSize.w * 0.45) : undefined,
            maxHeight: Math.max(210, Math.round(canvasSize.h * 0.46)),
            backgroundColor: 'rgba(8, 38, 17, 0.86)',
            borderRadius: 24,
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.28)',
            elevation: 16,
            overflow: 'hidden',
            transform: [
              { scale: glassSlideAnim },
              {
                translateY: glassSlideAnim.interpolate({
                  inputRange: [0.88, 1],
                  outputRange: [16, 0],
                }),
              },
            ],
          }}
        >
          <ScrollView contentContainerStyle={{ padding: 14, gap: 9 }} nestedScrollEnabled>
            {/* 1. BRANCH FLOATING GLASS CARD */}
            {selectedPin ? (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontSize: 9.5, fontWeight: '800', color: NGZ_THEME.lime, letterSpacing: 0.6 }}>
                        BRANCH • {selectedPin.branch.code}
                      </Text>
                      {branchRegion && (
                        <TouchableOpacity
                          onPress={() => selectRegion(branchRegion)}
                          style={{ backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#E2EFE5' }}>
                            ← {branchRegion.name}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: '#FFFFFF', marginTop: 2 }}>
                      {selectedPin.branch.name}
                    </Text>
                    <Text style={{ fontSize: 11, color: 'rgba(226, 239, 229, 0.85)' }} numberOfLines={1}>
                      {branchZone ? `${branchZone.name} • ` : ''}
                      {selectedDistrict?.name || selectedPin.branch.address || 'Sri Lanka'} • Target{' '}
                      {formatLKR(selectedPin.branch.monthly_target, true)} ({branchTargetPct}%)
                    </Text>
                  </View>
                  <TouchableOpacity onPress={resetView} style={glassCloseCircle}>
                    <X size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={{ height: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
                  <View style={{ width: `${branchTargetPct}%`, height: '100%', backgroundColor: NGZ_THEME.lime }} />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CAPITAL</Text>
                    <Text style={[glassStatValue, { color: NGZ_THEME.lime }]}>{formatLKR(selectedPin.vol, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>OPEX</Text>
                    <Text style={glassStatValue}>{formatLKR(selectedPin.exp, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>NET P&amp;L</Text>
                    <Text style={[glassStatValue, { color: selectedPin.net >= 0 ? '#86EFAC' : '#FDA4AF' }]}>
                      {formatLKR(selectedPin.net, true)}
                    </Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CLIENTS / DEALS</Text>
                    <Text style={glassStatValue}>
                      {selectedPin.invCount} / {selectedPin.dealsCount}
                    </Text>
                  </View>
                </View>
              </>
            ) : selectedRegion && regionStats ? (
              /* 2. REGION FLOATING GLASS CARD */
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontSize: 9.5, fontWeight: '800', color: NGZ_THEME.lime, letterSpacing: 0.6 }}>
                        REGION • {selectedRegion.code}
                      </Text>
                      {regionStats.parentZone && (
                        <TouchableOpacity
                          onPress={() => selectZone(regionStats.parentZone!)}
                          style={{ backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 }}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#E2EFE5' }}>
                            ← {regionStats.parentZone.name}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: '#FFFFFF', marginTop: 2 }}>
                      {selectedRegion.name}
                    </Text>
                    <Text style={{ fontSize: 11, color: 'rgba(226, 239, 229, 0.85)' }}>
                      {regionStats.branches.length} Branch(es) • Target {formatLKR(selectedRegion.monthly_target, true)} ({regionStats.targetPct}%)
                    </Text>
                  </View>
                  <TouchableOpacity onPress={resetView} style={glassCloseCircle}>
                    <X size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={{ height: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
                  <View style={{ width: `${regionStats.targetPct}%`, height: '100%', backgroundColor: NGZ_THEME.lime }} />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CAPITAL</Text>
                    <Text style={[glassStatValue, { color: NGZ_THEME.lime }]}>{formatLKR(regionStats.vol, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>OPEX</Text>
                    <Text style={glassStatValue}>{formatLKR(regionStats.exp, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>NET P&amp;L</Text>
                    <Text style={glassStatValue}>{formatLKR(regionStats.net, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CLIENTS / DEALS</Text>
                    <Text style={glassStatValue}>
                      {regionStats.invCount} / {regionStats.dealsCount}
                    </Text>
                  </View>
                </View>

                {regionStats.branches.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {regionStats.branches.map((br) => (
                      <TouchableOpacity
                        key={br.id}
                        onPress={() => selectBranch(br)}
                        style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 11 }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                          {br.name} →
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </>
            ) : selectedZone && zoneStats ? (
              /* 3. ZONE FLOATING GLASS CARD */
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: NGZ_THEME.lime, letterSpacing: 0.6 }}>
                      ZONE • {selectedZone.code}
                    </Text>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: '#FFFFFF', marginTop: 1 }}>
                      {selectedZone.name}
                    </Text>
                    <Text style={{ fontSize: 11, color: 'rgba(226, 239, 229, 0.85)' }}>
                      {zoneStats.regions.length} Region(s) • {zoneStats.branches.length} Branch(es) • Target{' '}
                      {formatLKR(selectedZone.monthly_target, true)} ({zoneStats.targetPct}%)
                    </Text>
                  </View>
                  <TouchableOpacity onPress={resetView} style={glassCloseCircle}>
                    <X size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={{ height: 4, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.16)', overflow: 'hidden' }}>
                  <View style={{ width: `${zoneStats.targetPct}%`, height: '100%', backgroundColor: NGZ_THEME.lime }} />
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CAPITAL</Text>
                    <Text style={[glassStatValue, { color: NGZ_THEME.lime }]}>{formatLKR(zoneStats.vol, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>OPEX</Text>
                    <Text style={glassStatValue}>{formatLKR(zoneStats.exp, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>NET P&amp;L</Text>
                    <Text style={glassStatValue}>{formatLKR(zoneStats.net, true)}</Text>
                  </View>
                  <View style={[glassStatCell, { minWidth: isCompactPhone ? '46%' : '22%' }]}>
                    <Text style={glassStatLabel}>CLIENTS / DEALS</Text>
                    <Text style={glassStatValue}>
                      {zoneStats.invCount} / {zoneStats.dealsCount}
                    </Text>
                  </View>
                </View>

                {zoneStats.regions.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {zoneStats.regions.map((rg) => (
                      <TouchableOpacity
                        key={rg.id}
                        onPress={() => selectRegion(rg)}
                        style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 11 }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                          {rg.name} →
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </>
            ) : selectedDistrict ? (
              /* 4. DISTRICT FALLBACK FLOATING GLASS CARD */
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: NGZ_THEME.lime, letterSpacing: 0.6 }}>
                      {selectedDistrict.province.toUpperCase()} PROVINCE
                    </Text>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: '#FFFFFF', marginTop: 1 }}>
                      {selectedDistrict.name} District
                    </Text>
                    <Text style={{ fontSize: 11, color: 'rgba(226, 239, 229, 0.85)' }}>
                      {districtBranches.length} Branch(es) • Volume:{' '}
                      {formatLKR(districtStats[selectedDistrict.code.toUpperCase()]?.volume || 0, true)}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={resetView} style={glassCloseCircle}>
                    <X size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                {districtBranches.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {districtBranches.map((db) => (
                      <TouchableOpacity
                        key={db.branch.id}
                        onPress={() => selectBranch(db.branch)}
                        style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 11 }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                          Inspect {db.branch.name} →
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </>
            ) : null}
          </ScrollView>
        </Animated.View>
      ) : (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 88,
            alignSelf: 'center',
            backgroundColor: 'rgba(8, 38, 17, 0.72)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.24)',
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 99,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <LocateFixed size={12} color={NGZ_THEME.lime} />
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#FFFFFF' }}>
            Tap a Zone, Region, Branch, or Map Pin
          </Text>
        </View>
      )}
    </View>
  );
}

const topGlassPillGroup = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  backgroundColor: 'rgba(8, 38, 17, 0.74)',
  borderWidth: 1,
  borderColor: 'rgba(255, 255, 255, 0.24)',
  borderRadius: 14,
  padding: 3,
  gap: 3,
};

const floatingChipStyle = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 5,
  backgroundColor: 'rgba(8, 38, 17, 0.76)',
  borderWidth: 1,
  borderColor: 'rgba(255, 255, 255, 0.24)',
  paddingHorizontal: 11,
  paddingVertical: 6,
  borderRadius: 99,
};

const floatingChipActiveStyle = {
  backgroundColor: NGZ_THEME.lime,
  borderColor: '#FFFFFF',
};

const floatingChipText = {
  fontSize: 11,
  fontWeight: '800' as const,
  color: '#FFFFFF',
};

const glassIconBtnStyle = {
  width: 28,
  height: 28,
  borderRadius: 10,
  backgroundColor: 'rgba(255,255,255,0.12)',
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};

const glassCloseCircle = {
  width: 26,
  height: 26,
  borderRadius: 13,
  backgroundColor: 'rgba(255,255,255,0.16)',
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};

const glassStatCell = {
  flex: 1,
  backgroundColor: 'rgba(255,255,255,0.1)',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.14)',
  borderRadius: 12,
  paddingHorizontal: 9,
  paddingVertical: 7,
};

const glassStatLabel = {
  fontSize: 9,
  color: 'rgba(216, 240, 221, 0.78)',
  fontWeight: '800' as const,
  letterSpacing: 0.5,
};

const glassStatValue = {
  fontSize: 12.5,
  fontWeight: '900' as const,
  color: '#FFFFFF',
  marginTop: 1,
};
