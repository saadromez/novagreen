import React, { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import {
  formatLKR,
  latLngToSvg,
  MAP_VIEWBOX,
  SRI_LANKA_DISTRICTS,
  type Branch,
  type Expense,
  type Proposal,
  type Zone,
} from '@novagreen/shared';
import { NGZ_THEME } from '../theme';

interface SriLankaNativeMapProps {
  zones: Zone[];
  branches: Branch[];
  proposals: Proposal[];
  expenses: Expense[];
  compact?: boolean;
  onSelectBranch?: (branch: Branch) => void;
}

export function SriLankaNativeMap({
  zones,
  branches,
  proposals,
  expenses,
  compact = false,
}: SriLankaNativeMapProps) {
  const [selectedDistrictCode, setSelectedDistrictCode] = useState<string | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);

  const districtStats = useMemo(() => {
    const map: Record<string, { volume: number; count: number }> = {};
    const approved = proposals.filter((p) => p.status === 'approved');
    for (const b of branches) {
      const code = (b.district_code || '').trim().toUpperCase();
      if (!code) continue;
      if (!map[code]) map[code] = { volume: 0, count: 0 };
      const brProps = approved.filter((p) => p.branch_id === b.id);
      map[code].volume += brProps.reduce((s, p) => s + Number(p.principal_amount || 0), 0);
      map[code].count += brProps.length;
    }
    return map;
  }, [branches, proposals]);

  const branchPins = useMemo(
    () =>
      branches
        .filter((b) => Number.isFinite(Number(b.latitude)) && Number.isFinite(Number(b.longitude)))
        .map((b) => {
          const pt = latLngToSvg(Number(b.latitude), Number(b.longitude));
          const vol = proposals
            .filter((p) => p.status === 'approved' && p.branch_id === b.id)
            .reduce((s, p) => s + Number(p.principal_amount || 0), 0);
          const exp = expenses
            .filter((e) => e.status === 'approved' && e.scope === 'branch' && e.branch_id === b.id)
            .reduce((s, e) => s + Number(e.amount || 0), 0);
          return { branch: b, x: pt.x, y: pt.y, vol, exp };
        }),
    [branches, proposals, expenses]
  );

  const selectedPin = branchPins.find((p) => p.branch.id === selectedBranchId) || null;
  const selectedDistrict = selectedDistrictCode
    ? SRI_LANKA_DISTRICTS.find((d) => d.code === selectedDistrictCode) || null
    : null;
  const districtBranches = selectedDistrictCode
    ? branches.filter((b) => (b.district_code || '').toUpperCase() === selectedDistrictCode)
    : [];

  return (
    <View
      style={{
        backgroundColor: NGZ_THEME.card,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: NGZ_THEME.border,
        padding: compact ? 12 : 14,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <View>
          <Text style={{ fontSize: 13.5, fontWeight: '800', color: NGZ_THEME.forest }}>
            Sri Lanka Live Territory Map
          </Text>
          <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted }}>
            Tap any district or branch pin for NAC details ({branches.length} Offices • {zones.length} Zones)
          </Text>
        </View>
        {(selectedDistrictCode || selectedBranchId) && (
          <TouchableOpacity
            onPress={() => {
              setSelectedDistrictCode(null);
              setSelectedBranchId(null);
            }}
            style={{
              backgroundColor: NGZ_THEME.lime,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 99,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: NGZ_THEME.forest }}>Reset</Text>
          </TouchableOpacity>
        )}
      </View>

      <View
        style={{
          flexDirection: compact ? 'column' : 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: NGZ_THEME.cream,
          borderRadius: 16,
          padding: 10,
          borderWidth: 1,
          borderColor: NGZ_THEME.borderSoft,
        }}
      >
        <View style={{ width: compact ? '100%' : 210, height: compact ? 255 : 295, alignItems: 'center', justifyContent: 'center' }}>
          <Svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${MAP_VIEWBOX.width} ${MAP_VIEWBOX.height}`}
          >
            <G>
              {SRI_LANKA_DISTRICTS.map((d) => {
                const stat = districtStats[d.code.toUpperCase()];
                const isSel = selectedDistrictCode === d.code;
                let fill = '#E5ECD6';
                if (stat && stat.volume > 0) fill = '#B8DA43';
                if (stat && stat.volume >= 3000000) fill = '#4A8C38';
                if (isSel) fill = NGZ_THEME.forest;

                return (
                  <Path
                    key={d.code}
                    d={d.svgPath}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth={isSel ? 2.5 : 1.2}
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
                      setSelectedDistrictCode(branch.district_code || null);
                    }}
                  >
                    <Circle
                      cx={x}
                      cy={y}
                      r={isSel ? 12 : 8}
                      fill={isSel ? NGZ_THEME.lime : NGZ_THEME.forest}
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                    />
                    <SvgText
                      x={x + 11}
                      y={y + 4}
                      fontSize={16}
                      fontWeight="700"
                      fill={NGZ_THEME.forest}
                    >
                      {branch.code}
                    </SvgText>
                  </G>
                );
              })}
            </G>
          </Svg>
        </View>

        <View style={{ flex: 1, width: '100%', gap: 8 }}>
          {selectedPin ? (
            <View
              style={{
                backgroundColor: NGZ_THEME.forest,
                borderRadius: 14,
                padding: 12,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime, textTransform: 'uppercase' }}>
                Selected Branch • {selectedPin.branch.code}
              </Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#FFFFFF' }}>{selectedPin.branch.name}</Text>
              <Text style={{ fontSize: 11, color: '#D1E7D6' }}>
                {selectedDistrict?.name || selectedPin.branch.address || 'Sri Lanka'} • Target {formatLKR(selectedPin.branch.monthly_target, true)}
              </Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 6 }}>
                <View>
                  <Text style={{ fontSize: 9.5, color: '#A7CCB0' }}>INVESTMENT</Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: NGZ_THEME.lime }}>
                    {formatLKR(selectedPin.vol, true)}
                  </Text>
                </View>
                <View>
                  <Text style={{ fontSize: 9.5, color: '#A7CCB0' }}>OPEX / COSTS</Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' }}>
                    {formatLKR(selectedPin.exp, true)}
                  </Text>
                </View>
              </View>
            </View>
          ) : selectedDistrict ? (
            <View
              style={{
                backgroundColor: NGZ_THEME.forest,
                borderRadius: 14,
                padding: 12,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 10, fontWeight: '800', color: NGZ_THEME.lime, textTransform: 'uppercase' }}>
                Selected District ({selectedDistrict.province})
              </Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#FFFFFF' }}>{selectedDistrict.name}</Text>
              <Text style={{ fontSize: 11.5, color: '#D1E7D6' }}>
                {districtBranches.length} Active Branch(es) • Volume:{' '}
                {formatLKR(districtStats[selectedDistrict.code.toUpperCase()]?.volume || 0, true)}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: NGZ_THEME.forest }} />
                <Text style={{ fontSize: 11, fontWeight: '700', color: NGZ_THEME.ink }}>
                  Active Branch Pin ({branchPins.length})
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: '#B8DA43' }} />
                <Text style={{ fontSize: 11, fontWeight: '600', color: NGZ_THEME.muted }}>
                  Active Investment District
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: '#E5ECD6' }} />
                <Text style={{ fontSize: 11, fontWeight: '600', color: NGZ_THEME.muted }}>
                  Expansion Territory
                </Text>
              </View>
              <Text style={{ fontSize: 10.5, color: NGZ_THEME.muted, marginTop: 4 }}>
                Tap a green pin or district polygon on the map to inspect local capital & expenses.
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
