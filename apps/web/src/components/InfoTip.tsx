'use client';

import React, { useState } from 'react';
import { Info } from 'lucide-react';

export function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={text}
        className="w-4 h-4 rounded-full border border-slate-300 text-slate-400 hover:border-[#0D4A1F] hover:text-[#0D4A1F] inline-flex items-center justify-center transition cursor-pointer"
      >
        <Info className="w-2.5 h-2.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 w-64 rounded-xl bg-slate-900/95 backdrop-blur-md text-white text-[11px] font-normal leading-relaxed px-3 py-2 shadow-xl border border-white/10 pointer-events-none"
        >
          {text}
        </span>
      )}
    </span>
  );
}
