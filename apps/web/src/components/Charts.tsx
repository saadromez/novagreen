'use client';

import React, { useState } from 'react';
import { formatLKR } from '@novagreen/shared';

interface SeriesPoint {
  label: string;
  value: number;
}

export function PortfolioAreaChart({
  data,
  title = 'Capital & Cash Flow Performance',
}: {
  data: SeriesPoint[];
  title?: string;
}) {
  const [range, setRange] = useState<'1M' | '6M' | '1Y' | 'All'>('1Y');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleData =
    range === '1M'
      ? data.slice(-4)
      : range === '6M'
      ? data.slice(-6)
      : data;

  const width = 560;
  const height = 220;
  const padL = 54;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(1, ...visibleData.map((d) => d.value)) * 1.12;
  const minVal = Math.min(0, ...visibleData.map((d) => d.value));
  const span = Math.max(1, maxVal - minVal);

  const points = visibleData.map((d, i) => {
    const x = padL + (visibleData.length <= 1 ? plotW / 2 : (i / (visibleData.length - 1)) * plotW);
    const y = padT + plotH - ((d.value - minVal) / span) * plotH;
    return { x, y, ...d };
  });

  // Smooth cubic bezier path
  const linePath = points.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x} ${pt.y}`;
    const prev = points[idx - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x} ${padT + plotH} L ${points[0].x} ${padT + plotH} Z`
      : '';

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          {hoverIdx !== null && points[hoverIdx] ? (
            <p className="text-xs text-slate-500 mt-0.5">
              {points[hoverIdx].label}: <span className="font-semibold text-slate-900">{formatLKR(points[hoverIdx].value)}</span>
            </p>
          ) : (
            <p className="text-xs text-slate-400 mt-0.5">Approved capital inflow & project return trajectory</p>
          )}
        </div>
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
          {(['1M', '6M', '1Y', 'All'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition cursor-pointer ${
                range === r
                  ? 'bg-[#0D4A1F] text-[#C4E344] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 overflow-visible">
        <defs>
          <linearGradient id="limeAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C4E344" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#0D4A1F" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {gridTicks.map((t) => {
          const y = padT + plotH - t * plotH;
          const val = minVal + t * span;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px]">
                {val >= 1_000_000 ? `${(val / 1_000_000).toFixed(1)}M` : `${Math.round(val / 1000)}K`}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#limeAreaGrad)" />}
        {linePath && <path d={linePath} fill="none" stroke="#0D4A1F" strokeWidth="2.5" strokeLinecap="round" />}

        {points.map((pt, idx) => (
          <g
            key={pt.label + idx}
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
            className="cursor-pointer"
          >
            <circle
              cx={pt.x}
              cy={pt.y}
              r={hoverIdx === idx ? 5.5 : 3}
              fill={hoverIdx === idx ? '#0D4A1F' : '#16A34A'}
              stroke="#FFFFFF"
              strokeWidth="2"
            />
            <text x={pt.x} y={height - 8} textAnchor="middle" className="fill-slate-400 text-[10px]">
              {pt.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function CapitalDonutChart({
  segments,
  title = 'Capital Allocation',
  centerLabel = '100%',
  centerSub = 'Total Pool',
}: {
  segments: DonutSegment[];
  title?: string;
  centerLabel?: string;
  centerSub?: string;
}) {
  const total = segments.reduce((s, seg) => s + Math.max(0, seg.value), 0) || 1;
  const radius = 58;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <span className="text-xs text-slate-400">Live Breakdown</span>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5 my-auto">
        <div className="relative w-40 h-40 shrink-0">
          <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
            <circle cx="80" cy="80" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="22" />
            {segments.map((seg) => {
              const frac = Math.max(0, seg.value) / total;
              const dash = frac * circumference;
              const offset = -cumulative * circumference;
              cumulative += frac;
              if (dash <= 0) return null;
              return (
                <circle
                  key={seg.label}
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="22"
                  strokeDasharray={`${Math.max(0, dash - 2)} ${circumference}`}
                  strokeDashoffset={offset}
                  strokeLinecap="butt"
                />
              );
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-xl font-bold text-slate-900">{centerLabel}</span>
            <span className="text-[11px] text-slate-400">{centerSub}</span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-2.5">
          {segments.map((seg) => {
            const pct = Math.round((Math.max(0, seg.value) / total) * 100);
            return (
              <div key={seg.label} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
                  <span className="text-slate-600 truncate">{seg.label}</span>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <span className="font-semibold text-slate-900">{pct}%</span>
                  <span className="text-slate-400 ml-1.5">{formatLKR(seg.value, true)}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function MiniSparkline({ stroke = '#0D4A1F' }: { stroke?: string }) {
  return (
    <svg viewBox="0 0 90 36" className="w-20 h-9 shrink-0">
      <path
        d="M 4 28 L 16 28 Q 22 28 22 20 L 22 14 Q 22 8 28 8 L 36 8 Q 42 8 42 16 L 42 24 Q 42 30 48 30 L 58 30 Q 64 30 64 18 L 64 10 Q 64 4 70 4 L 86 4"
        fill="none"
        stroke={stroke}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
