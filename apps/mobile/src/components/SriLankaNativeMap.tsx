import React, { useMemo, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { LocateFixed, MapPin, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react-native';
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
  onSelectBranch?: (branch: Branch) => void;
}

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type MapColorMode = 'zones' | 'heat' | 'profit';

const DEFAULT_BOX: ViewBoxRect = {
  x: -14,
  y: -12,
  w: MAP_VIEWBOX.width + 28,
  h: MAP_VIEWBOX.height + 24,
};

function focusViewBox(
  districtCodes: string[],
  point: { x: number; y: number } | null,
  zoomFactor: number,
  targetAspectRatio: number
): ViewBoxRect {
  let baseBox = DEFAULT_BOX;

  if (point) {
    const rawW = 155;
    const rawH = rawW / targetAspectRatio;
    baseBox = {
      x: point.x - rawW / 2,
      y: point.y - rawH / 2,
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
      const rawW = Math.max(maxX - minX, 110) + 56;
      const rawH = Math.max(maxY - minY, 130) + 56;
      let w = rawW;
      let h = rawH;
      if (w / h > targetAspectRatio) {
        h = w / targetAspectRatio;
      } else {
        w = h * targetAspectRatio;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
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
  branches,
  proposals,
  expenses,
  investors = [],
  compact = false,
  onSelectBranch,
}: SriLankaNativeMapProps) {
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [selectedDistrictCode, setSelectedDistrictCode] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<MapColorMode>('zones');
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [canvasWidth, setCanvasWidth] = useState<number>(compact ? 300 : 250);

  const selectedZone = zones.find((z) => z.id === selectedZoneId) || null;

  const districtStats = useMemo(() => {
    const map: Record<string, { volume: number; expenses: number; count: number; zoneColor?: string }> = {};
    const approved = proposals.filter((p) => p.status === 'approved');
    for (const z of zones) {
      for (const code of z.assigned_districts || []) {
        const up = code.trim().toUpperCase();
        if (!map[up]) map[up] = { volume: 0, expenses: 0, count: 0, zoneColor: z.color };
        else map[up].zoneColor = z.color;
      }
    }
    for (const b of branches) {
      const code = (b.district_code || '').trim().toUpperCase();
      if (!code) continue;
      if (!map[code]) map[code] = { volume: 0, expenses: 0, count: 0 };
      const brProps = approved.filter((p) => p.branch_id === b.id);
      const brExp = expenses
        .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id === b.id)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      map[code].volume += brProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      map[code].expenses += brExp;
      map[code].count += brProps.length;
    }
    return map;
  }, [branches, proposals, expenses, zones]);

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

        const brProps = proposals.filter((p) => p.status === 'approved' && p.branch_id === b.id);
        const vol = brProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
        const exp = expenses
          .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id === b.id)
          .reduce((s, e) => s + Number(e.amount || 0), 0);
        const invCount =
          investors.length > 0
            ? new Set(brProps.map((p) => p.investor_id)).size
            : brProps.length;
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
    [branches, proposals, expenses, investors]
  );

  const selectedPin = branchPins.find((p) => p.branch.id === selectedBranchId) || null;
  const selectedDistrict = selectedDistrictCode
    ? DISTRICT_BY_CODE[selectedDistrictCode.toUpperCase()] || null
    : null;
  const districtBranches = selectedDistrictCode
    ? branchPins.filter((p) => (p.branch.district_code || '').toUpperCase() === selectedDistrictCode.toUpperCase())
    : [];

  // Keep SVG tall enough for Sri Lanka overview, or aspect-matched when focused on a region/branch
  const mapHeight = compact ? 305 : 330;
  const containerRatio = Math.max(0.55, canvasWidth / mapHeight);

  const focusCodes = useMemo(() => {
    if (selectedDistrictCode) return [selectedDistrictCode.toUpperCase()];
    if (selectedZone) return (selectedZone.assigned_districts || []).map((d) => d.toUpperCase());
    return [];
  }, [selectedDistrictCode, selectedZone]);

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

  const isFocused = Boolean(selectedZoneId || selectedDistrictCode || selectedBranchId || zoomLevel > 1);
  const pinScale = isFocused ? 0.72 : 1;

  const resetView = () => {
    setSelectedZoneId(null);
    setSelectedDistrictCode(null);
    setSelectedBranchId(null);
    setZoomLevel(1);
  };

  return (
    <View
      style={{
        backgroundColor: NGZ_THEME.card,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: NGZ_THEME.border,
        padding: compact ? 11 : 14,
        gap: 10,
      }}
    >
      {/* Header + Zoom Toolbar */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: NGZ_THEME.forest }}>
            Sri Lanka Territory Map
          </Text>
          <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
            {branches.length} Offices • {zones.length} Zones • Tap zone, branch chip, or pin
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <TouchableOpacity
            onPress={() => setZoomLevel((z) => Math.min(2.6, Number((z + 0.4).toFixed(1))))}
            style={iconToolBtnStyle}
            accessibilityLabel="Zoom in map"
          >
            <ZoomIn size={14} color={NGZ_THEME.forest} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setZoomLevel((z) => Math.max(1, Number((z - 0.4).toFixed(1))))}
            style={iconToolBtnStyle}
            accessibilityLabel="Zoom out map"
          >
            <ZoomOut size={14} color={NGZ_THEME.forest} />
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
                paddingVertical: 6,
                borderRadius: 99,
              }}
            >
              <RotateCcw size={11} color={NGZ_THEME.forest} />
              <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.forest }}>All</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Color Mode + Quick Zone Selector Strip */}
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(
            [
              { id: 'zones', label: 'Zones' },
              { id: 'heat', label: 'Capital Heat' },
              { id: 'profit', label: 'Net Margin' },
            ] as const
          ).map((m) => {
            const active = colorMode === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                onPress={() => setColorMode(m.id)}
                style={{
                  flex: 1,
                  paddingVertical: 6,
                  borderRadius: 10,
                  alignItems: 'center',
                  backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.creamAlt,
                }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '800', color: active ? NGZ_THEME.lime : NGZ_THEME.muted }}>
                  {m.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {zones.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            <TouchableOpacity
              onPress={() => {
                setSelectedZoneId(null);
                setSelectedDistrictCode(null);
                setSelectedBranchId(null);
              }}
              style={[
                zonePillStyle,
                !selectedZoneId && !selectedDistrictCode && !selectedBranchId && {
                  backgroundColor: NGZ_THEME.forest,
                  borderColor: NGZ_THEME.forest,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: '800',
                  color: !selectedZoneId && !selectedDistrictCode && !selectedBranchId ? NGZ_THEME.lime : NGZ_THEME.ink,
                }}
              >
                All Sri Lanka
              </Text>
            </TouchableOpacity>
            {zones.map((z) => {
              const active = selectedZoneId === z.id;
              return (
                <TouchableOpacity
                  key={z.id}
                  onPress={() => {
                    setSelectedZoneId(z.id);
                    setSelectedDistrictCode(null);
                    setSelectedBranchId(null);
                  }}
                  style={[
                    zonePillStyle,
                    active && { backgroundColor: NGZ_THEME.forest, borderColor: NGZ_THEME.forest },
                  ]}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: z.color || NGZ_THEME.lime,
                    }}
                  />
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: active ? NGZ_THEME.lime : NGZ_THEME.ink }}>
                    {z.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Responsive Interactive Map + Inspector Container */}
      <View
        style={{
          flexDirection: compact ? 'column' : 'row',
          alignItems: 'stretch',
          gap: 10,
        }}
      >
        {/* High-Contrast Map Frame with Dynamic Zoom ViewBox */}
        <View
          onLayout={(ev) => {
            const w = ev.nativeEvent.layout.width;
            if (w > 40 && Math.abs(w - canvasWidth) > 4) {
              setCanvasWidth(w);
            }
          }}
          style={{
            width: compact ? '100%' : 245,
            height: mapHeight,
            backgroundColor: '#0A2E14',
            borderRadius: 16,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: NGZ_THEME.canopy,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Svg
            width="100%"
            height="100%"
            viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
          >
            <Rect
              x={activeViewBox.x - 50}
              y={activeViewBox.y - 50}
              width={activeViewBox.w + 100}
              height={activeViewBox.h + 100}
              fill="#0A2E14"
            />
            <G>
              {SRI_LANKA_DISTRICTS.map((d) => {
                const codeUp = d.code.toUpperCase();
                const stat = districtStats[codeUp];
                const isSel = selectedDistrictCode?.toUpperCase() === codeUp;
                const inSelectedZone =
                  !selectedZone || (selectedZone.assigned_districts || []).some((dc) => dc.toUpperCase() === codeUp);

                let fill = '#1B4332';
                if (colorMode === 'zones') {
                  if (stat?.zoneColor) fill = stat.zoneColor;
                  else if (stat && stat.volume > 0) fill = '#4A8C38';
                } else if (colorMode === 'heat') {
                  const ratio = (stat?.volume || 0) / maxDistrictVol;
                  fill = ratio <= 0 ? '#163B23' : ratio < 0.3 ? '#15803D' : ratio < 0.7 ? '#4A8C38' : '#C4E344';
                } else {
                  const net = (stat?.volume || 0) - (stat?.expenses || 0);
                  fill = net > 0 ? '#22C55E' : net < 0 ? '#E11D48' : '#163B23';
                }

                if (isSel) fill = '#C4E344';

                return (
                  <Path
                    key={d.code}
                    d={d.svgPath}
                    fill={fill}
                    fillOpacity={inSelectedZone ? 0.94 : 0.35}
                    stroke={isSel ? '#FFFFFF' : '#08220F'}
                    strokeWidth={(isSel ? 2.8 : 1.1) * pinScale}
                    onPress={() => {
                      setSelectedDistrictCode(d.code);
                      setSelectedBranchId(null);
                    }}
                  />
                );
              })}

              {branchPins.map(({ branch, x, y }) => {
                const isSel = selectedBranchId === branch.id;
                return (
                  <G
                    key={branch.id}
                    onPress={() => {
                      setSelectedBranchId(branch.id);
                      if (branch.district_code) setSelectedDistrictCode(branch.district_code);
                      onSelectBranch?.(branch);
                    }}
                  >
                    {/* Large invisible finger hit target for reliable small-phone taps */}
                    <Circle cx={x} cy={y} r={24 * pinScale} fill="transparent" />
                    <Circle
                      cx={x}
                      cy={y}
                      r={(isSel ? 13 : 9) * pinScale}
                      fill={isSel ? '#C4E344' : '#FFFFFF'}
                      stroke="#0D4A1F"
                      strokeWidth={2.5 * pinScale}
                    />
                    <Circle
                      cx={x}
                      cy={y}
                      r={(isSel ? 5 : 3.5) * pinScale}
                      fill="#0D4A1F"
                    />
                    <SvgText
                      x={x + 12 * pinScale}
                      y={y + 4 * pinScale}
                      fontSize={14 * pinScale}
                      fontWeight="800"
                      fill="#08220F"
                      stroke="#08220F"
                      strokeWidth={3 * pinScale}
                    >
                      {branch.code}
                    </SvgText>
                    <SvgText
                      x={x + 12 * pinScale}
                      y={y + 4 * pinScale}
                      fontSize={14 * pinScale}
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

          {/* Bottom-left quick location overlay */}
          <View
            style={{
              position: 'absolute',
              bottom: 8,
              left: 8,
              right: 8,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              pointerEvents: 'none',
            }}
          >
            <View
              style={{
                backgroundColor: 'rgba(8,34,15,0.82)',
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 99,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <LocateFixed size={11} color={NGZ_THEME.lime} />
              <Text style={{ fontSize: 10, fontWeight: '700', color: '#FFFFFF' }}>
                {selectedPin
                  ? `${selectedPin.branch.name} (${selectedPin.branch.code})`
                  : selectedDistrict
                  ? `${selectedDistrict.name} District`
                  : selectedZone
                  ? `${selectedZone.name}`
                  : 'All 25 Districts'}
              </Text>
            </View>
          </View>
        </View>

        {/* Inspector Panel + Touch-Friendly Branch Pin Selector */}
        <View style={{ flex: 1, gap: 8, justifyContent: 'space-between' }}>
          {selectedPin ? (
            <View
              style={{
                backgroundColor: NGZ_THEME.forest,
                borderRadius: 15,
                padding: 12,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime, textTransform: 'uppercase' }}>
                  Branch Office • {selectedPin.branch.code}
                </Text>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#D1E7D6' }}>
                  {selectedPin.dealsCount} Active Deal(s)
                </Text>
              </View>
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' }}>{selectedPin.branch.name}</Text>
              <Text style={{ fontSize: 11, color: '#D1E7D6' }}>
                {selectedDistrict?.name || selectedPin.branch.address || 'Sri Lanka'} • Monthly Target{' '}
                {formatLKR(selectedPin.branch.monthly_target, true)}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, padding: 8 }}>
                  <Text style={{ fontSize: 9.5, color: '#A7CCB0', fontWeight: '700' }}>CAPITAL</Text>
                  <Text style={{ fontSize: 13, fontWeight: '900', color: NGZ_THEME.lime }}>
                    {formatLKR(selectedPin.vol, true)}
                  </Text>
                </View>
                <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, padding: 8 }}>
                  <Text style={{ fontSize: 9.5, color: '#A7CCB0', fontWeight: '700' }}>EXPENSES</Text>
                  <Text style={{ fontSize: 13, fontWeight: '900', color: '#FFFFFF' }}>
                    {formatLKR(selectedPin.exp, true)}
                  </Text>
                </View>
                <View style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, padding: 8 }}>
                  <Text style={{ fontSize: 9.5, color: '#A7CCB0', fontWeight: '700' }}>INVESTORS</Text>
                  <Text style={{ fontSize: 13, fontWeight: '900', color: '#FFFFFF' }}>{selectedPin.invCount}</Text>
                </View>
              </View>
            </View>
          ) : selectedDistrict ? (
            <View
              style={{
                backgroundColor: NGZ_THEME.forest,
                borderRadius: 15,
                padding: 12,
                gap: 5,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime, textTransform: 'uppercase' }}>
                {selectedDistrict.province} Province
              </Text>
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: '#FFFFFF' }}>
                {selectedDistrict.name} District
              </Text>
              <Text style={{ fontSize: 11.5, color: '#D1E7D6' }}>
                {districtBranches.length} Branch(es) • Capital:{' '}
                {formatLKR(districtStats[selectedDistrict.code.toUpperCase()]?.volume || 0, true)}
              </Text>
              {districtBranches.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {districtBranches.map((db) => (
                    <TouchableOpacity
                      key={db.branch.id}
                      onPress={() => {
                        setSelectedBranchId(db.branch.id);
                        onSelectBranch?.(db.branch);
                      }}
                      style={{ backgroundColor: NGZ_THEME.lime, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                        Focus {db.branch.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          ) : (
            <View
              style={{
                backgroundColor: NGZ_THEME.cream,
                borderRadius: 14,
                padding: 11,
                borderWidth: 1,
                borderColor: NGZ_THEME.border,
                gap: 5,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: NGZ_THEME.forest }}>
                National Territory Snapshot
              </Text>
              <Text style={{ fontSize: 11, color: NGZ_THEME.muted }}>
                Tap any branch office chip below to focus the map and inspect capital, OPEX, and investor counts.
              </Text>
            </View>
          )}

          {/* Large Touch-Friendly Branch Selector Cards (Guaranteed usable on 320px-390px phones!) */}
          <View style={{ gap: 5 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.muted, textTransform: 'uppercase' }}>
              Branch Locations ({branchPins.length})
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {branchPins.map(({ branch, vol, dealsCount }) => {
                const active = selectedBranchId === branch.id;
                return (
                  <TouchableOpacity
                    key={branch.id}
                    onPress={() => {
                      setSelectedBranchId(branch.id);
                      if (branch.district_code) setSelectedDistrictCode(branch.district_code);
                      onSelectBranch?.(branch);
                    }}
                    style={{
                      minWidth: 136,
                      paddingHorizontal: 11,
                      paddingVertical: 9,
                      borderRadius: 13,
                      borderWidth: 1,
                      borderColor: active ? NGZ_THEME.forest : NGZ_THEME.border,
                      backgroundColor: active ? NGZ_THEME.forest : NGZ_THEME.cream,
                      gap: 2,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <MapPin size={12} color={active ? NGZ_THEME.lime : NGZ_THEME.forest} />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '800',
                          color: active ? '#FFFFFF' : NGZ_THEME.ink,
                        }}
                        numberOfLines={1}
                      >
                        {branch.name}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        color: active ? NGZ_THEME.lime : NGZ_THEME.forestMid,
                      }}
                    >
                      {formatLKR(vol, true)} • {dealsCount} deal(s)
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </View>
    </View>
  );
}

const iconToolBtnStyle = {
  width: 28,
  height: 28,
  borderRadius: 9,
  backgroundColor: NGZ_THEME.creamAlt,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};

const zonePillStyle = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 5,
  paddingHorizontal: 10,
  paddingVertical: 6,
  borderRadius: 99,
  borderWidth: 1,
  borderColor: NGZ_THEME.border,
  backgroundColor: NGZ_THEME.cream,
};
