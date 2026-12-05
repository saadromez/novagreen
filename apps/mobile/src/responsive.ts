import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

export type DeviceTier = 'phone_5' | 'phone_6' | 'tablet_7' | 'tablet_10';

export interface ResponsiveMetrics {
  width: number;
  height: number;
  isLandscape: boolean;
  deviceTier: DeviceTier;
  isCompactPhone: boolean;
  isTablet: boolean;
  columns: 1 | 2 | 3;
  kpiColumns: 2 | 4;
  iconNav: number;
  iconSm: number;
  btnPadV: number;
  btnPadH: number;
  btnFont: number;
  cardPad: number;
  pagePad: number;
  gridGap: number;
  heroValueFont: number;
  titleFont: number;
  subFont: number;
  modalMaxWidth: number;
}

export function useResponsiveLayout(): ResponsiveMetrics {
  const { width, height } = useWindowDimensions();

  return useMemo(() => {
    const isLandscape = width > height;
    const shortestSide = Math.min(width, height);

    let deviceTier: DeviceTier = 'phone_6';
    if (shortestSide < 365) deviceTier = 'phone_5';
    else if (shortestSide < 580) deviceTier = 'phone_6';
    else if (shortestSide < 760) deviceTier = 'tablet_7';
    else deviceTier = 'tablet_10';

    const isCompactPhone = deviceTier === 'phone_5';
    const isTablet = deviceTier === 'tablet_7' || deviceTier === 'tablet_10';

    const columns: 1 | 2 | 3 = width >= 980 ? 3 : width >= 600 ? 2 : 1;
    const kpiColumns: 2 | 4 = width >= 720 ? 4 : 2;
    const compactControls = isTablet || isLandscape;

    return {
      width,
      height,
      isLandscape,
      deviceTier,
      isCompactPhone,
      isTablet,
      columns,
      kpiColumns,
      iconNav: compactControls ? 18 : isCompactPhone ? 18 : 20,
      iconSm: compactControls ? 14 : 16,
      btnPadV: compactControls ? 9 : isCompactPhone ? 10 : 11,
      btnPadH: compactControls ? 13 : 14,
      btnFont: compactControls ? 12 : 13,
      cardPad: isCompactPhone ? 12 : 14,
      pagePad: isTablet ? 18 : isLandscape ? 14 : isCompactPhone ? 11 : 15,
      gridGap: isTablet || isLandscape ? 12 : 10,
      heroValueFont: isCompactPhone ? 21 : isTablet ? 25 : 23,
      titleFont: compactControls ? 15 : 16,
      subFont: compactControls ? 11.5 : 12,
      modalMaxWidth: isTablet ? 640 : isLandscape ? 560 : 460,
    };
  }, [width, height]);
}
