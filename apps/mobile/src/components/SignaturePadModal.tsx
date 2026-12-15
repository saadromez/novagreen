import React, { useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { NGZ_THEME } from '../theme';

export interface DrawnSignaturesMap {
  investorSvg?: string;
  bdoSvg?: string;
  managerSvg?: string;
}

export function SignaturePadModal(props: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSave: (svgMarkup: string) => void;
}) {
  const { visible, title, onClose, onSave } = props;
  const { width } = useWindowDimensions();
  const padWidth = Math.min(320, Math.max(230, Math.floor(width - 78)));
  const padHeight = Math.round((padWidth / 320) * 180);

  const [paths, setPaths] = useState<string[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const currentRef = useRef<string>('');

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const start = `M ${locationX.toFixed(1)} ${locationY.toFixed(1)}`;
          currentRef.current = start;
          setCurrentPath(start);
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const next = `${currentRef.current} L ${locationX.toFixed(1)} ${locationY.toFixed(1)}`;
          currentRef.current = next;
          setCurrentPath(next);
        },
        onPanResponderRelease: () => {
          const finished = currentRef.current;
          if (finished) {
            setPaths((prev) => [...prev, finished]);
          }
          currentRef.current = '';
          setCurrentPath('');
        },
      }),
    []
  );

  const handleClear = () => {
    setPaths([]);
    setCurrentPath('');
    currentRef.current = '';
  };

  const handleSave = () => {
    const allPaths = currentPath ? [...paths, currentPath] : paths;
    if (allPaths.length === 0) return;
    const svgPaths = allPaths
      .map(
        (d) =>
          `<path d="${d}" stroke="#0f172a" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round" />`
      )
      .join('');
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${padWidth} ${padHeight}" style="width:150px;height:52px;display:block;">${svgPaths}</svg>`;
    onSave(svgMarkup);
    handleClear();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(6, 27, 18, 0.72)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
        }}
      >
        <View
          style={{
            width: '100%',
            maxWidth: 380,
            backgroundColor: '#FFFFFF',
            borderRadius: 20,
            padding: 15,
            gap: 12,
            borderWidth: 1,
            borderColor: NGZ_THEME.border,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <Text style={{ fontSize: 14.5, fontWeight: '900', color: NGZ_THEME.forest, flex: 1 }} numberOfLines={1}>
              {title}
            </Text>
            <TouchableOpacity onPress={onClose} style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: NGZ_THEME.muted }}>Close</Text>
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 11.5, color: NGZ_THEME.muted, lineHeight: 16 }}>
            Sign inside the box below using your finger. It syncs straight to Admin &amp; embeds onto the Proposal / Agreement PDFs.
          </Text>

          <View
            {...panResponder.panHandlers}
            style={{
              width: padWidth,
              height: padHeight,
              alignSelf: 'center',
              backgroundColor: '#F8FAFC',
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: NGZ_THEME.forest,
              borderRadius: 14,
              overflow: 'hidden',
            }}
          >
            <Svg width="100%" height="100%" viewBox={`0 0 ${padWidth} ${padHeight}`}>
              {paths.map((d, i) => (
                <Path
                  key={i}
                  d={d}
                  stroke="#0f172a"
                  strokeWidth={2.6}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {Boolean(currentPath) && (
                <Path
                  d={currentPath}
                  stroke="#0f172a"
                  strokeWidth={2.6}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </Svg>
          </View>

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TouchableOpacity
              onPress={handleClear}
              style={{
                flex: 1,
                backgroundColor: NGZ_THEME.creamAlt,
                borderRadius: 12,
                paddingVertical: 11,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontWeight: '700', color: NGZ_THEME.ink, fontSize: 12.5 }}>Clear</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={paths.length === 0 && !currentPath}
              onPress={handleSave}
              style={{
                flex: 1.5,
                backgroundColor: NGZ_THEME.forest,
                borderRadius: 12,
                paddingVertical: 11,
                alignItems: 'center',
                opacity: paths.length === 0 && !currentPath ? 0.5 : 1,
              }}
            >
              <Text style={{ fontWeight: '900', color: NGZ_THEME.lime, fontSize: 12.5 }}>
                Save Signature
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
